// Орлого/зарлагын API: нэвтрэлт + Netlify Blobs хадгалалт
import { getStore } from "@netlify/blobs";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { isValidDate, validateLoan, validatePayment, computeLoan, summarizeLoans, LOAN_EXPENSE_CATEGORY } from "../lib/loans.mjs";

const STORE_NAME = "orlogo-zarlaga";
const COOKIE = "oz_session";
const SESSION_TTL = 7 * 24 * 3600; // 7 хоног (секунд)
const TYPES = ["income", "expense"];
const MAX_AMOUNT = 1e13;

export const config = { path: "/api/*" };

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : undefined) ?? process.env[k];

function secret() {
  const s = env("SESSION_SECRET");
  if (!s || s.length < 16) throw new Error("SESSION_SECRET тохируулаагүй эсвэл хэт богино");
  return s;
}

const sign = (payload) => createHmac("sha256", secret()).update(payload).digest("base64url");

function safeEq(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  // уртыг нуухын тулд hash-ээр харьцуулна
  const ha = createHmac("sha256", "cmp").update(ba).digest();
  const hb = createHmac("sha256", "cmp").update(bb).digest();
  return timingSafeEqual(ha, hb) && ba.length === bb.length;
}

function makeSession() {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL;
  const payload = `v1.${exp}.${randomUUID()}`;
  return `${payload}.${sign(payload)}`;
}

function isAuthed(req) {
  const raw = req.headers.get("cookie") || "";
  const m = raw.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!m) return false;
  const token = decodeURIComponent(m.slice(COOKIE.length + 1));
  const i = token.lastIndexOf(".");
  if (i < 0) return false;
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  try {
    if (!safeEq(sig, sign(payload))) return false;
  } catch {
    return false;
  }
  const [v, exp] = payload.split(".");
  return v === "v1" && Number(exp) > Date.now() / 1000;
}

function cookieHeader(value, maxAge) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

const store = () => getStore({ name: STORE_NAME, consistency: "strong" });
const monthKey = (m) => `month/${m}`;
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");

const LOANS_KEY = "loans/all";
async function readLoans() {
  return (await store().get(LOANS_KEY, { type: "json" })) || [];
}
async function writeLoans(list) {
  await store().setJSON(LOANS_KEY, list);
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
async function removeEntry(id) {
  const m = String(id || "").slice(0, 7);
  if (!isMonth(m)) return false;
  const list = await readMonth(m);
  const idx = list.findIndex((e) => e.id === id);
  if (idx < 0) return false;
  list.splice(idx, 1);
  await writeMonth(m, list);
  return true;
}

async function readMonth(m) {
  return (await store().get(monthKey(m), { type: "json" })) || [];
}
async function writeMonth(m, list) {
  list.sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
  if (list.length) await store().setJSON(monthKey(m), list);
  else await store().delete(monthKey(m));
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

async function readBody(req) {
  const ct = req.headers.get("content-type") || "";
  if (!ct.includes("application/json")) return null; // CSRF хамгаалалтын нэмэлт давхарга
  try { return await req.json(); } catch { return null; }
}

export default async (req) => {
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
      if (!safeEq(body.password, expected)) {
        await new Promise((r) => setTimeout(r, 600)); // brute-force удаашруулах
        return json({ error: "Нууц үг буруу байна" }, 401);
      }
      return json({ ok: true }, 200, { "set-cookie": cookieHeader(makeSession(), SESSION_TTL) });
    }
    if (path === "/logout" && method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": cookieHeader("", 0) });
    }

    // --- Доорх бүх зам нэвтрэлт шаардана ---
    if (!isAuthed(req)) return json({ error: "Нэвтрээгүй байна" }, 401);

    if (path === "/me" && method === "GET") return json({ ok: true });

    if (path === "/entries" && method === "GET") {
      const m = url.searchParams.get("month");
      if (!isMonth(m)) return json({ error: "Сар буруу (YYYY-MM)" }, 400);
      const entries = await readMonth(m);
      return json({ month: m, entries, summary: summarize(entries) });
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
        list.splice(idx, 1);
        await writeMonth(oldMonth, list);
        return json({ ok: true });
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
        list[idx] = { ...loan, ...upd, updatedAt: now };
        await writeLoans(list);
        return json({ loan: list[idx] });
      }
      if (!isPayments && method === "DELETE") {
        // Холбогдсон зарлагын бичлэгүүд гүйлгээний түүхэнд үлдэнэ (бодит зарцуулалт байсан тул)
        list.splice(idx, 1);
        await writeLoans(list);
        return json({ ok: true });
      }
      if (isPayments && !payId && method === "POST") {
        const body = await readBody(req);
        if (!body) return json({ error: "JSON өгөгдөл шаардлагатай" }, 400);
        const { errors, payment } = validatePayment(body);
        if (errors.length) return json({ error: errors.join(", ") }, 400);
        const full = { id: `pm_${randomUUID()}`, ...payment, expenseId: null, createdAt: now };
        if (body.addExpense !== false) {
          const desc = `${loan.lender} — зээлийн төлбөр` + (payment.note ? ` (${payment.note})` : "");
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
        const expenseRemoved = removed.expenseId ? await removeEntry(removed.expenseId) : false;
        loan.updatedAt = now;
        await writeLoans(list);
        return json({ ok: true, expenseRemoved });
      }
    }

    return json({ error: "Олдсонгүй" }, 404);
  } catch (err) {
    console.error(err);
    return json({ error: "Серверийн алдаа" }, 500);
  }
};
