// Орлого/зарлагын API-ийн цөм — платформоос үл хамаарна (Cloudflare Worker, Netlify Function хоёулаа ашиглана).
// Web Crypto (crypto.subtle) ашигладаг тул Node 20+ болон Workers runtime дээр ажиллана.
// storage adapter: { getJSON(key), setJSON(key, value), delete(key), listKeys(prefix) }
import { isValidDate, validateLoan, validatePayment, computeLoan, summarizeLoans, LOAN_EXPENSE_CATEGORY } from "./loans.mjs";

const COOKIE = "oz_session";
const SESSION_TTL = 7 * 24 * 3600; // "Сануулах" сонгоогүй: browser session cookie, сервер 7 хоногоор хязгаарлана
const REMEMBER_TTL = 30 * 24 * 3600; // "Энэ төхөөрөмж дээр сануулах": 30 хоног
export const UNDO_TTL_MS = 60 * 60 * 1000; // устгасан зүйлийг 1 цагийн дотор сэргээж болно (UI 5 сек харуулна)
const TYPES = ["income", "expense"];
const MAX_AMOUNT = 1e13;


const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

let S = null;      // storage adapter (хүсэлт бүрт тохируулна; нэг deployment-д ижил)
let ENV = () => undefined;
const env = (k) => ENV(k);
const randomUUID = () => crypto.randomUUID();
const enc = new TextEncoder();

function secret() {
  const s = env("SESSION_SECRET");
  if (!s || s.length < 16) throw new Error("SESSION_SECRET тохируулаагүй эсвэл хэт богино");
  return s;
}

const keyCache = new Map();
async function hmacKey(secretStr) {
  if (!keyCache.has(secretStr)) {
    keyCache.set(secretStr, crypto.subtle.importKey("raw", enc.encode(secretStr), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));
  }
  return keyCache.get(secretStr);
}
async function hmac(secretStr, data) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secretStr), enc.encode(data)));
}
function b64url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const sign = async (payload) => b64url(await hmac(secret(), payload));

// Тогтмол хугацаат харьцуулалт: хоёуланг нь HMAC-аар hash хийгээд байт бүрийг XOR-оор харьцуулна (урт нуугдана)
async function safeEq(a, b) {
  const ha = await hmac("cmp", String(a));
  const hb = await hmac("cmp", String(b));
  let diff = String(a).length === String(b).length ? 0 : 1;
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

async function makeSession(ttl) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const payload = `v1.${exp}.${randomUUID()}`;
  return `${payload}.${await sign(payload)}`;
}

async function isAuthed(req) {
  const raw = req.headers.get("cookie") || "";
  const m = raw.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!m) return false;
  const token = decodeURIComponent(m.slice(COOKIE.length + 1));
  const i = token.lastIndexOf(".");
  if (i < 0) return false;
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  try {
    if (!(await safeEq(sig, await sign(payload)))) return false;
  } catch {
    return false;
  }
  const [v, exp] = payload.split(".");
  return v === "v1" && Number(exp) > Date.now() / 1000;
}

// maxAge === null → session cookie (browser хаахад устна); хугацааг токен доторх exp-ээр сервер шалгана
function cookieHeader(value, maxAge) {
  const age = maxAge === null ? "" : `; Max-Age=${maxAge}`;
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict${age}`;
}

const monthKey = (m) => `month/${m}`;
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");

const LOANS_KEY = "loans/all";
async function readLoans() {
  return (await S.getJSON(LOANS_KEY)) || [];
}
async function writeLoans(list) {
  await S.setJSON(LOANS_KEY, list);
}

// Зарлагын бичлэг нэмэх/устгах (зээлийн төлбөрөөс)
async function addEntry(entry) {
  const m = entry.date.slice(0, 7);
  const now = new Date().toISOString();
  const full = { id: `${m}_${randomUUID()}`, ...entry, createdAt: now, updatedAt: now };
  const list = await readMonth(m);
  list.push(full);
  await writeMonth(m, list);
  return full;
}
// --- Устгасныг буцаах (undo) ---
async function putTrash(kind, data) {
  // хуучирсан trash-ийг цэвэрлэх
  try {
    const keys = await S.listKeys("trash/");
    const cutoff = Date.now() - UNDO_TTL_MS;
    await Promise.all(keys.filter((k) => Number(k.split("/")[1]?.split("_")[0]) < cutoff).map((k) => S.delete(k)));
  } catch (e) { console.error("trash cleanup", e); }
  const token = `${Date.now()}_${randomUUID()}`;
  await S.setJSON(`trash/${token}`, { kind, data });
  return token;
}
async function restoreEntry(entry) {
  const m = entry.date.slice(0, 7);
  const list = await readMonth(m);
  if (!list.some((e) => e.id === entry.id)) list.push(entry);
  await writeMonth(m, list);
}

async function removeEntry(id) {
  const m = String(id || "").slice(0, 7);
  if (!isMonth(m)) return false;
  const list = await readMonth(m);
  const idx = list.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const [removed] = list.splice(idx, 1);
  await writeMonth(m, list);
  return removed;
}

async function readMonth(m) {
  return (await S.getJSON(monthKey(m))) || [];
}
async function writeMonth(m, list) {
  list.sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
  if (list.length) await S.setJSON(monthKey(m), list);
  else await S.delete(monthKey(m));
}

function validate(body) {
  const errors = [];
  const date = String(body?.date || "");
  const type = String(body?.type || "");
  const category = String(body?.category || "").trim().slice(0, 60);
  const description = String(body?.description || "").trim().slice(0, 500);
  const amount = Number(body?.amount);
  if (!isValidDate(date)) errors.push("Огноо буруу");
  if (!TYPES.includes(type)) errors.push("Төрөл буруу");
  if (!category) errors.push("Ангилал оруулна уу");
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) errors.push("Дүн эерэг бүхэл тоо байх ёстой");
  return { errors, entry: { date, type, category, amount, description } };
}

function summarize(list) {
  let income = 0, expense = 0;
  const cats = {};
  for (const e of list) {
    if (e.type === "income") income += e.amount; else expense += e.amount;
    const k = `${e.type}|${e.category}`;
    cats[k] = (cats[k] || 0) + e.amount;
  }
  const byCategory = Object.entries(cats)
    .map(([k, total]) => { const [type, category] = k.split("|"); return { type, category, total }; })
    .sort((a, b) => b.total - a.total);
  return { income, expense, balance: income - expense, count: list.length, byCategory };
}

// Өмнөх бүх сарын (m-ээс өмнөх) орлого − зарлага: сар дамжсан үлдэгдэл. Хадгалсан бичлэгээс тооцно, юу ч бичихгүй.
async function openingBalanceBefore(m) {
  const keys = await S.listKeys("month/");
  const prev = keys.map((k) => k.slice("month/".length)).filter((k) => isMonth(k) && k < m);
  const lists = await Promise.all(prev.map((k) => readMonth(k)));
  let bal = 0;
  for (const list of lists) for (const e of list) bal += e.type === "income" ? e.amount : -e.amount;
  return bal;
}

async function readBody(req) {
  const ct = req.headers.get("content-type") || "";
  if (!ct.includes("application/json")) return null; // CSRF хамгаалалтын нэмэлт давхарга
  try { return await req.json(); } catch { return null; }
}

/**
 * @param {Request} req
 * @param {{ storage: {getJSON:Function,setJSON:Function,delete:Function,listKeys:Function}, getEnv: (k:string)=>string|undefined }} ctx
 */
export async function handleApi(req, { storage, getEnv }) {
  S = storage;
  ENV = getEnv;
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
  const method = req.method;

  try {
    // --- Нэвтрэлт ---
    if (path === "/login" && method === "POST") {
      const expected = env("APP_PASSWORD");
      if (!expected) return json({ error: "APP_PASSWORD тохируулаагүй" }, 500);
      const body = await readBody(req);
      if (!body || typeof body.password !== "string") return json({ error: "Нууц үг оруулна уу" }, 400);
      if (!(await safeEq(body.password, expected))) {
        await new Promise((r) => setTimeout(r, 600)); // brute-force удаашруулах
        return json({ error: "Нууц үг буруу байна" }, 401);
      }
      const remember = body.remember === true;
      const ttl = remember ? REMEMBER_TTL : SESSION_TTL;
      return json({ ok: true, remember }, 200, { "set-cookie": cookieHeader(await makeSession(ttl), remember ? ttl : null) });
    }
    if (path === "/logout" && method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": cookieHeader("", 0) });
    }

    // Нэвтэрсэн эсэхийг 200-аар буцаана (апп ачааллахад browser console-д 401 алдаа гаргахгүй)
    if (path === "/session" && method === "GET") return json({ authed: await isAuthed(req) });

    // --- Доорх бүх зам нэвтрэлт шаардана ---
    if (!(await isAuthed(req))) return json({ error: "Нэвтрээгүй байна" }, 401);

    if (path === "/me" && method === "GET") return json({ ok: true });

    if (path === "/entries" && method === "GET") {
      const m = url.searchParams.get("month");
      if (!isMonth(m)) return json({ error: "Сар буруу (YYYY-MM)" }, 400);
      const [entries, openingBalance] = await Promise.all([readMonth(m), openingBalanceBefore(m)]);
      const summary = summarize(entries);
      summary.openingBalance = openingBalance;
      summary.closingBalance = openingBalance + summary.balance;
      return json({ month: m, entries, summary });
    }

    if (path === "/entries" && method === "POST") {
      const body = await readBody(req);
      if (!body) return json({ error: "JSON өгөгдөл шаардлагатай" }, 400);
      const { errors, entry } = validate(body);
      if (errors.length) return json({ error: errors.join(", ") }, 400);
      return json({ entry: await addEntry(entry) }, 201);
    }

    const idMatch = path.match(/^\/entries\/(\d{4}-\d{2})_([0-9a-f-]{36})$/);
    if (idMatch && (method === "PUT" || method === "DELETE")) {
      const oldMonth = idMatch[1];
      const id = `${idMatch[1]}_${idMatch[2]}`;
      const list = await readMonth(oldMonth);
      const idx = list.findIndex((e) => e.id === id);
      if (idx < 0) return json({ error: "Бичлэг олдсонгүй" }, 404);

      if (method === "DELETE") {
        const [removed] = list.splice(idx, 1);
        await writeMonth(oldMonth, list);
        return json({ ok: true, undoToken: await putTrash("entry", removed) });
      }

      const body = await readBody(req);
      if (!body) return json({ error: "JSON өгөгдөл шаардлагатай" }, 400);
      const { errors, entry } = validate(body);
      if (errors.length) return json({ error: errors.join(", ") }, 400);
      const prev = list[idx];
      const newMonth = entry.date.slice(0, 7);
      const now = new Date().toISOString();
      if (newMonth === oldMonth) {
        list[idx] = { ...prev, ...entry, updatedAt: now };
        await writeMonth(oldMonth, list);
        return json({ entry: list[idx] });
      }
      // Өөр сар руу шилжүүлэх
      const moved = { ...prev, ...entry, id: `${newMonth}_${randomUUID()}`, updatedAt: now };
      const target = await readMonth(newMonth);
      target.push(moved);
      await writeMonth(newMonth, target);
      list.splice(idx, 1);
      await writeMonth(oldMonth, list);
      return json({ entry: moved });
    }

    // --- Устгасныг сэргээх ---
    if (path === "/undo" && method === "POST") {
      const body = await readBody(req);
      const token = String(body?.token || "");
      if (!/^\d{13}_[0-9a-f-]{36}$/.test(token)) return json({ error: "Буруу token" }, 400);
      if (Date.now() - Number(token.split("_")[0]) > UNDO_TTL_MS) return json({ error: "Сэргээх хугацаа дууссан" }, 410);
      const key = `trash/${token}`;
      const item = await S.getJSON(key);
      if (!item) return json({ error: "Сэргээх зүйл олдсонгүй эсвэл аль хэдийн сэргээсэн" }, 410);
      if (item.kind === "entry") await restoreEntry(item.data);
      else if (item.kind === "loan") {
        const loans = await readLoans();
        if (!loans.some((l) => l.id === item.data.id)) loans.push(item.data);
        await writeLoans(loans);
      } else if (item.kind === "payment") {
        const loans = await readLoans();
        const loan = loans.find((l) => l.id === item.data.loanId);
        if (!loan) return json({ error: "Зээл нь устсан байна" }, 409);
        if (!loan.payments.some((p) => p.id === item.data.payment.id))
          loan.payments = [...loan.payments, item.data.payment].sort((a, b) => a.date.localeCompare(b.date));
        await writeLoans(loans);
        if (item.data.expense) await restoreEntry(item.data.expense);
      }
      await S.delete(key);
      return json({ ok: true, kind: item.kind });
    }

    // --- Зээл ---
    if (path === "/loans" && method === "GET") {
      const today = url.searchParams.get("today");
      if (!isValidDate(today)) return json({ error: "today параметр буруу (YYYY-MM-DD)" }, 400);
      const loans = (await readLoans()).map((l) => ({ ...l, calc: computeLoan(l, today) }));
      return json({ today, loans, summary: summarizeLoans(loans) });
    }

    if (path === "/loans" && method === "POST") {
      const body = await readBody(req);
      if (!body) return json({ error: "JSON өгөгдөл шаардлагатай" }, 400);
      const { errors, loan } = validateLoan(body);
      if (errors.length) return json({ error: errors.join(", ") }, 400);
      const now = new Date().toISOString();
      const full = { id: `ln_${randomUUID()}`, ...loan, payments: [], createdAt: now, updatedAt: now };
      const list = await readLoans();
      list.push(full);
      await writeLoans(list);
      return json({ loan: full }, 201);
    }

    const loanMatch = path.match(/^\/loans\/(ln_[0-9a-f-]{36})(?:\/payments(?:\/(pm_[0-9a-f-]{36}))?)?$/);
    if (loanMatch) {
      const [, loanId, payId] = loanMatch;
      const isPayments = path.includes("/payments");
      const list = await readLoans();
      const idx = list.findIndex((l) => l.id === loanId);
      if (idx < 0) return json({ error: "Зээл олдсонгүй" }, 404);
      const loan = list[idx];
      const now = new Date().toISOString();

      if (!isPayments && method === "PUT") {
        const body = await readBody(req);
        if (!body) return json({ error: "JSON өгөгдөл шаардлагатай" }, 400);
        const { errors, loan: upd } = validateLoan(body);
        if (errors.length) return json({ error: errors.join(", ") }, 400);
        // app талбаргүй (хуучин) хүсэлт ирвэл одоогийн бүлгийг хадгална
        if (body.app === undefined) upd.app = loan.app || "";
        // schedule талбаргүй хүсэлт: хугацаа таарч байвал одоогийн хуваарийг хадгална
        if (body.schedule === undefined) upd.schedule = Array.isArray(loan.schedule) && loan.schedule.length === upd.termMonths ? loan.schedule : null;
        list[idx] = { ...loan, ...upd, updatedAt: now };
        await writeLoans(list);
        return json({ loan: list[idx] });
      }
      if (!isPayments && method === "DELETE") {
        // Холбогдсон зарлагын бичлэгүүд гүйлгээний түүхэнд үлдэнэ (бодит зарцуулалт байсан тул)
        const [removed] = list.splice(idx, 1);
        await writeLoans(list);
        return json({ ok: true, undoToken: await putTrash("loan", removed) });
      }
      if (isPayments && !payId && method === "POST") {
        const body = await readBody(req);
        if (!body) return json({ error: "JSON өгөгдөл шаардлагатай" }, 400);
        const { errors, payment } = validatePayment(body);
        if (errors.length) return json({ error: errors.join(", ") }, 400);
        const full = { id: `pm_${randomUUID()}`, ...payment, expenseId: null, createdAt: now };
        if (body.addExpense !== false) {
          const desc = `${loan.app ? loan.app + " · " : ""}${loan.lender} — зээлийн төлбөр` + (payment.note ? ` (${payment.note})` : "");
          const entry = await addEntry({ date: payment.date, type: "expense", category: LOAN_EXPENSE_CATEGORY, amount: payment.amount, description: desc.slice(0, 500) });
          full.expenseId = entry.id;
        }
        loan.payments = [...(loan.payments || []), full].sort((a, b) => a.date.localeCompare(b.date));
        loan.updatedAt = now;
        await writeLoans(list);
        return json({ payment: full }, 201);
      }
      if (isPayments && payId && method === "DELETE") {
        const pIdx = (loan.payments || []).findIndex((p) => p.id === payId);
        if (pIdx < 0) return json({ error: "Төлбөр олдсонгүй" }, 404);
        const [removed] = loan.payments.splice(pIdx, 1);
        // Энэ төлбөрөөс үүссэн зарлагын бичлэгийг хамт устгана
        const expense = removed.expenseId ? await removeEntry(removed.expenseId) : null;
        loan.updatedAt = now;
        await writeLoans(list);
        const undoToken = await putTrash("payment", { loanId, payment: removed, expense });
        return json({ ok: true, expenseRemoved: !!expense, undoToken });
      }
    }

    return json({ error: "Олдсонгүй" }, 404);
  } catch (err) {
    console.error(err);
    return json({ error: "Серверийн алдаа" }, 500);
  }
}
