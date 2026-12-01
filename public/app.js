"use strict";
// ================= Тогтмолууд =================
const CATS = {
  expense: ["Хоол", "Түрээс", "Тээвэр", "Цахилгаан/Ус", "Маркетинг", "Зээлийн төлбөр", "Цалин", "Бусад"],
  income: ["Цалин", "Борлуулалт", "Түрээс", "Бусад"],
};
const TYPE_LABEL = { income: "Орлого", expense: "Зарлага" };
const $ = (id) => document.getElementById(id);
const state = { month: "", entries: [], editing: null, type: "expense", category: "" };
const loanState = { loans: [], editing: null, payLoan: null, viewPay: null, open: new Set(), hist: new Set(), autoPay: true, autoDay: true, group: null, listScroll: 0, schedVals: [] };

// ================= Туслах функцууд =================
const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// "Өнөөдөр" — Улаанбаатарын цагаар (утасны цагийн бүсээс үл хамаарна)
const TZ = "Asia/Ulaanbaatar";
const today = () => { try { return new Date().toLocaleDateString("sv-SE", { timeZone: TZ }); } catch { return isoDate(new Date()); } };
const addDays = (iso, n) => { const t = new Date(iso + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const yesterday = () => addDays(today(), -1);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const fmt = (n) => (n < 0 ? "−" : "") + Math.abs(n).toLocaleString("en-US") + "₮";
const fmtNum = (n) => (Number.isFinite(n) ? n.toLocaleString("en-US") : "");
const parseAmount = (s) => { const d = String(s).replace(/[^\d]/g, ""); return d ? Number(d) : NaN; };
const parseDecimal = (s) => { const v = String(s).replace(",", ".").replace(/[^\d.]/g, ""); return v === "" ? NaN : Number(v); };
const fmtDate = (iso) => (iso ? iso.replace(/-/g, ".") : "—");                       // 2026.11.29
const monthLabel = (m) => { const [y, mm] = m.split("-"); return `${y} оны ${Number(mm)}-р сар`; };
const dayLabel = (iso) => iso === today() ? "Өнөөдөр" : iso === yesterday() ? "Өчигдөр" : `${Number(iso.slice(5, 7))}-р сарын ${Number(iso.slice(8, 10))}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtRate = (r) => String(r).replace(".", ",");
const annuity = (P, ratePct, n) => {
  const r = ratePct / 100;
  if (!(P > 0) || !(n > 0) || !(r >= 0)) return 0;
  return r === 0 ? Math.ceil(P / n) : Math.round((P * r) / (1 - Math.pow(1 + r, -n)));
};
// Зээлийн бүлэг (апп): app талбар, эс бөгөөс ББСБ-ийн нэрийн " – " / " (" -ээс өмнөх хэсэг (src/loans.mjs-тэй ижил)
const groupName = (l) => {
  const app = String(l?.app || "").trim();
  if (app) return app;
  const lender = String(l?.lender || "").trim();
  return lender.split(/\s+[–—-]\s+|\s*\(/)[0].trim() || lender || "Бусад";
};
// k-р төлөлтийн огноо (src/loans.mjs dueDate-тэй ижил)
const loanDueDate = (startDate, paymentDay, k) => {
  const [y, m] = startDate.split("-").map(Number);
  const idx = (m - 1) + k, yy = y + Math.floor(idx / 12), mm = (idx % 12) + 1;
  const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${pad(mm)}-${pad(Math.min(paymentDay, dim))}`;
};
const SCHED_MAX = 60;

// Апп бүрийн тогтмол өнгө (улаанаас зайлсхийсэн; цагаан дээр ≥4.5:1 тодрол). Мэдэгдэх аппуудад давхцахгүй өнгө,
// шинэ аппуудад нэрийн hash-аар нэмэлт палитраас сонгоно (мэдэгдэх 9-тэй давхцахгүй) → дахин ачаалахад өөрчлөгдөхгүй.
const APP_PALETTE = ["#0F766E", "#4338CA", "#B45309", "#7E22CE", "#A21CAF", "#15803D", "#0369A1", "#334155", "#4D7C0F"];
const APP_EXTRA = ["#1D4ED8", "#854D0E", "#6D28D9", "#0E7490", "#3F6212", "#57534E", "#9333EA", "#065F46"]; // шинэ аппуудад
const APP_COLOR_FIXED = {
  "numur app": 0, "tus app": 1, "simple app": 2, "sono app": 3, "pocket": 4,
  "lendmn": 5, "zeel.mn": 6, "cash24": 7, "pays.mn": 8,
};
function appColor(key) {
  if (key in APP_COLOR_FIXED) return APP_PALETTE[APP_COLOR_FIXED[key]];
  let h = 2166136261; for (const ch of key) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return APP_EXTRA[h % APP_EXTRA.length];
}
const appInitial = (name) => (String(name).trim().match(/[\p{L}\p{N}]/u) || ["?"])[0].toLocaleUpperCase("mn");
// Дараагийн төлөлт хүртэлх хоног
function dueInfo(date, { overdue = false, paid = false } = {}) {
  if (paid) return { text: "Төлөгдсөн", cls: "paid" };
  if (overdue) return { text: "Хэтэрсэн", cls: "late" };
  if (!date) return { text: "", cls: "" };
  const d = daysBetween(today(), date);
  if (d < 0) return { text: "Хэтэрсэн", cls: "late" };
  if (d === 0) return { text: "Өнөөдөр", cls: "soon" };
  if (d === 1) return { text: "Маргааш", cls: "soon" };
  return { text: `${d} хоногийн дараа`, cls: d <= 7 ? "soon" : "" };
}
const duePill = (i) => (i.text ? `<span class="due-pill ${i.cls}">${i.text}</span>` : "");
const avatar = (name) => `<span class="app-dot" aria-hidden="true">${esc(appInitial(name))}</span>`;
const groupKey = (name) => name.toLocaleLowerCase("mn").replace(/\s+/g, " ").trim();
const ICON = {
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>',
};

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method: opts.method || "GET",
      headers: opts.body ? { "content-type": "application/json" } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    throw new Error("Сүлжээний алдаа. Интернэтээ шалгаад дахин оролдоно уу.");
  }
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401 && path !== "/login") {
    sessionExpired();
    throw new Error("Нэвтрэх хугацаа дууссан");
  }
  if (!res.ok) throw new Error(data.error || "Алдаа гарлаа. Дахин оролдоно уу.");
  return data;
}

// Сесс дууссан/устсан: нээлттэй sheet-үүдийг хааж, нэвтрэх хуудас руу зөөлөн буцна
function sessionExpired() {
  const wasIn = !$("app-view").classList.contains("hidden");
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  hideToast();
  showLogin();
  if (wasIn) $("login-note").textContent = "Нэвтрэх хугацаа дууссан. Дахин нэвтэрнэ үү.";
}

// Давхар дарахаас хамгаалах: хүсэлт дуусах хүртэл товчийг идэвхгүй болгоно
function guarded(fn) {
  return async function (ev) {
    if (ev && ev.type === "submit") ev.preventDefault();
    const host = ev.currentTarget;
    if (host.dataset.busy === "1") return;
    host.dataset.busy = "1";
    const btn = host.tagName === "FORM" ? host.querySelector("[type=submit]") : host;
    const label = btn.textContent;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    const slow = setTimeout(() => { btn.textContent = "Түр хүлээнэ үү…"; }, 400);
    try { await fn.call(this, ev); }
    finally { clearTimeout(slow); btn.textContent = label; btn.disabled = false; btn.removeAttribute("aria-busy"); host.dataset.busy = "0"; }
  };
}

// Toast (+ undo)
function toast(msg, action) {
  const t = $("toast"), btn = $("toast-action");
  $("toast-text").textContent = msg;
  btn.classList.toggle("hidden", !action);
  btn.onclick = action ? async () => { btn.onclick = null; hideToast(); await action(); } : null;
  t.classList.remove("hidden");
  $("fab").classList.add("toast-hide"); // toast FAB-ийн байрлалд гарна, давхцахгүй
  clearTimeout(toast._t);
  toast._t = setTimeout(hideToast, action ? 5000 : 2200);
}
function hideToast() { $("toast").classList.add("hidden"); $("fab").classList.remove("toast-hide"); }
function undoToast(token, reload) {
  toast("Устгагдлаа", async () => {
    try { await api("/undo", { method: "POST", body: { token } }); toast("Сэргээлээ"); reload(); }
    catch (e) { toast(e.message); }
  });
}

// Sheets
// iOS Safari: гар нээгдэхэд layout viewport багасдаггүй, зөвхөн visual viewport багасдаг.
// Иймээс sheet-ийн өндөр (--vvh) болон доод зайг (--kb = гарын өндөр) visualViewport-оос тооцно.
function syncViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
  document.documentElement.style.setProperty("--vvh", `${Math.round(h)}px`);
  document.documentElement.style.setProperty("--kb", `${Math.round(kb)}px`);
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", syncViewport);
  window.visualViewport.addEventListener("scroll", syncViewport);
}
window.addEventListener("resize", syncViewport);
syncViewport();

// Sheet нээхэд талбар руу автоматаар focus хийхгүй (iOS дээр гар нээгдэж sheet-ийг далдалж байсан).
// showModal() нь эхний focus-лох элемент болох «✕» товч руу focus өгнө — гар нээгдэхгүй.
function openSheet(id) {
  const d = $(id);
  syncViewport();
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  document.documentElement.classList.add("sheet-open");
}
function closeSheet(id) { const d = $(id); if (d.open) d.close(); }
// Талбар focus авахад (гар нээгдсэний дараа) тухайн талбарыг sheet дотор харагдуулна
document.addEventListener("focusin", (ev) => {
  const d = ev.target.closest && ev.target.closest("dialog.sheet");
  if (!d || !ev.target.matches("input, textarea, select")) return;
  setTimeout(() => { syncViewport(); ev.target.scrollIntoView({ block: "nearest" }); }, 300);
});
document.querySelectorAll("dialog").forEach((d) => {
  d.addEventListener("close", () => { if (!document.querySelector("dialog[open]")) document.documentElement.classList.remove("sheet-open"); });
  d.addEventListener("click", (ev) => { if (ev.target === d) d.close(); }); // backdrop дээр дарвал хаана
  d.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => d.close()));
});

// Мөнгөн дүнгийн талбар: шууд мянгатын тусгаарлагч
function moneyInput(el) {
  el.addEventListener("input", () => {
    const digits = String(el.value).replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "").slice(0, 13); // ₮ бүхэл, 13 оронгоос ихгүй
    el.value = digits ? fmtNum(Number(digits)) : "";
  });
}
document.querySelectorAll("input[data-money], #f-amount").forEach(moneyInput);

// Огнооны талбар: харагдах текст 2026.11.29, native picker далд
function bindDate(inputId, textId, onChange) {
  const input = $(inputId);
  const sync = () => { $(textId).textContent = fmtDate(input.value); };
  input.addEventListener("input", () => { sync(); onChange && onChange(); });
  input.addEventListener("change", () => { sync(); onChange && onChange(); });
  return (v) => { input.value = v; sync(); };
}
const setEntryDate = bindDate("f-date", "f-date-text");
const setPayDate = bindDate("pm-date", "pm-date-text");
const setLoanStart = bindDate("ln-start", "ln-start-text", () => { if (loanState.autoDay) $("ln-day").value = Number($("ln-start").value.slice(8, 10)) || ""; if (typeof renderSched === "function") renderSched(); });

// ================= Нэвтрэх =================
function showLogin() {
  $("app-view").classList.add("hidden");
  $("login-view").classList.remove("hidden");
  setTimeout(() => $("password").focus(), 50);
}
function showApp() { $("login-view").classList.add("hidden"); $("app-view").classList.remove("hidden"); }
function loginError(msg) {
  $("login-error").textContent = msg;
  $("password").classList.toggle("invalid", !!msg);
  $("password").setAttribute("aria-invalid", msg ? "true" : "false");
}
$("password").addEventListener("input", () => { loginError(""); $("login-note").textContent = ""; });
$("pw-toggle").addEventListener("click", () => {
  const show = $("password").type === "password";
  $("password").type = show ? "text" : "password";
  $("pw-toggle").setAttribute("aria-pressed", String(show));
  $("pw-toggle").setAttribute("aria-label", show ? "Нууц үг нуух" : "Нууц үг харуулах");
  document.querySelector(".i-eye").classList.toggle("hidden", show);
  document.querySelector(".i-eye-off").classList.toggle("hidden", !show);
  $("password").focus();
});
$("login-form").addEventListener("submit", guarded(async (ev) => {
  ev.preventDefault();
  if (!$("password").value) return loginError("Нууц үгээ оруулна уу");
  try {
    await api("/login", { method: "POST", body: { password: $("password").value, remember: $("remember").checked } });
    $("password").value = ""; loginError(""); $("login-note").textContent = "";
    showApp(); switchTab(localStorage.getItem("oz_tab") || "tx");
  } catch (e) { loginError(e.message); $("password").select(); }
}));
$("logout").addEventListener("click", () => openSheet("logout-sheet"));
$("logout-confirm").addEventListener("click", guarded(async () => {
  try { await api("/logout", { method: "POST" }); } catch {}
  closeSheet("logout-sheet");
  state.entries = []; loanState.loans = []; loanState.group = null; showLogin();
}));

// ================= Табууд =================
let currentTab = "tx";
function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll(".tab").forEach((t) => { const on = t.dataset.tab === tab; t.classList.toggle("active", on); t.setAttribute("aria-selected", String(on)); });
  $("tab-tx").classList.toggle("hidden", tab !== "tx");
  $("tab-loans").classList.toggle("hidden", tab !== "loans");
  $("page-title").textContent = tab === "tx" ? "Гүйлгээ" : "Зээл";
  $("fab").setAttribute("aria-label", tab === "tx" ? "Шинэ гүйлгээ нэмэх" : "Шинэ зээл нэмэх");
  $("loans-back").classList.toggle("hidden", tab !== "loans" || !loanState.group);
  $("fab-text").textContent = tab === "tx" ? "Гүйлгээ" : "Зээл нэмэх";
  $("top-add-text").textContent = tab === "tx" ? "Гүйлгээ нэмэх" : "Зээл нэмэх";
  $("fab").classList.remove("away");
  localStorage.setItem("oz_tab", tab);
  window.scrollTo(0, 0);
  if (tab === "loans") loadLoans(); else load();
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
const addNew = () => (currentTab === "tx" ? openEntrySheet(null) : openLoanSheet(null, currentGroupName()));
$("fab").addEventListener("click", addNew);
$("top-add").addEventListener("click", addNew); // компьютер дээрх толгойн товч
// Доош гүйлгэхэд FAB нуугдаж, дээш гүйлгэхэд гарна
let lastY = window.scrollY;
window.addEventListener("scroll", () => {
  const y = window.scrollY, dy = y - lastY;
  if (Math.abs(dy) < 8) return;
  const atBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 4;
  $("fab").classList.toggle("away", dy > 0 && y > 80 && !atBottom);
  lastY = y;
}, { passive: true });

// ================= Гүйлгээ =================
function setMonth(m) {
  state.month = m;
  $("month-label").textContent = monthLabel(m);
  sessionStorage.setItem("oz_month", m); // зөвхөн энэ tab-ын хугацаанд; апп нээх бүрт одоогийн сар
  load();
}
function shiftMonth(delta) {
  const [y, m] = state.month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
}
$("prev-month").addEventListener("click", () => shiftMonth(-1));
$("next-month").addEventListener("click", () => shiftMonth(1));
$("month-label").addEventListener("click", () => setMonth(today().slice(0, 7)));

let loadSeq = 0, loanSeq = 0;
async function load() {
  const seq = ++loadSeq;
  if (!state.month) state.month = today().slice(0, 7);
  $("month-label").textContent = monthLabel(state.month);
  try {
    const data = await api(`/entries?month=${state.month}`);
    if (seq !== loadSeq) return; // хуучин хариу (сар хурдан солигдсон) — хаяна
    state.entries = data.entries;
    render(data.summary);
  } catch (e) { toast(e.message); }
}

// Сар дамжсан үлдэгдэл: opening = өмнөх бүх сарын (орлого − зарлага), closing = opening + энэ сарын
const signed = (n) => (n > 0 ? "+" : "") + fmt(n);
function carry(sum) {
  const opening = Number.isFinite(sum.openingBalance) ? sum.openingBalance : 0;
  const closing = Number.isFinite(sum.closingBalance) ? sum.closingBalance : opening + sum.balance;
  return { opening, closing };
}
function render(sum) {
  const { opening, closing } = carry(sum);
  $("t-balance").textContent = fmt(closing);
  $("t-balance").classList.toggle("c-expense", closing < 0);
  $("t-opening").textContent = fmt(opening);
  $("t-opening").classList.toggle("c-expense", opening < 0);
  $("t-month-net").textContent = signed(sum.balance);
  $("t-month-net").className = "money " + (sum.balance > 0 ? "c-income" : sum.balance < 0 ? "c-expense" : "");
  $("t-income").textContent = fmt(sum.income);
  $("t-expense").textContent = fmt(sum.expense);

  const groups = ["expense", "income"].map((type) => {
    const rows = sum.byCategory.filter((r) => r.type === type);
    if (!rows.length) return "";
    const total = type === "income" ? sum.income : sum.expense;
    return `<div class="bd-group ${type}"><h3>${TYPE_LABEL[type]}</h3>` + rows.map((r) => {
      const pct = total ? Math.round((r.total / total) * 100) : 0;
      return `<div class="bd-row"><span>${esc(r.category)} <span class="pct">${pct}%</span></span><b class="money">${fmt(r.total)}</b><div class="bar"><i data-w="${pct}"></i></div></div>`;
    }).join("") + `</div>`;
  }).join("");
  $("breakdown").innerHTML = groups || `<p class="empty">Энэ сард гүйлгээ алга.</p>`;

  // Өдрөөр бүлэглэх (шинэ нь дээрээ)
  const byDay = new Map();
  [...state.entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .forEach((e) => { if (!byDay.has(e.date)) byDay.set(e.date, []); byDay.get(e.date).push(e); });
  $("entries").innerHTML = byDay.size ? [...byDay].map(([day, list]) => {
    const net = list.reduce((s, e) => s + (e.type === "income" ? e.amount : -e.amount), 0);
    return `<div class="day-head"><span>${dayLabel(day)}</span><span class="money">${net > 0 ? "+" : ""}${fmt(net)}</span></div>
      <div class="card day">${list.map((e) => `
        <button class="row ${e.type}" data-id="${esc(e.id)}">
          <div class="main"><div class="title">${esc(e.category)}</div>${e.description ? `<div class="sub">${esc(e.description)}</div>` : ""}</div>
          <div class="amt">${e.type === "income" ? "+" : "−"}${fmt(e.amount)}</div>
        </button>`).join("")}</div>`;
  }).join("") : `<div class="card"><p class="empty">Гүйлгээ нэмэхийн тулд «+» товчийг дарна уу.</p></div>`;
  renderTxDesktop(sum, byDay);
  document.querySelectorAll(".bar i[data-w]").forEach((el) => { el.style.width = el.dataset.w + "%"; });
}
$("entries").addEventListener("click", (ev) => {
  const row = ev.target.closest(".row[data-id]");
  if (row) openEntrySheet(state.entries.find((e) => e.id === row.dataset.id));
});

// ================= Компьютерийн (өргөн дэлгэц) харагдац =================
// Утсан дээр CSS-ээр нуугдана (.d-only); өгөгдөл нь утасны хувилбартай ижил.
const WEEKDAY = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"];
const weekday = (iso) => WEEKDAY[new Date(iso + "T00:00:00Z").getUTCDay()];
const statCard = (label, value, sub = "", cls = "") =>
  `<div class="card stat ${cls}"><span class="stat-label">${label}</span><strong class="stat-val money">${value}</strong>${sub ? `<span class="stat-sub">${sub}</span>` : ""}</div>`;

function renderTxDesktop(sum, byDay) {
  const inc = state.entries.filter((e) => e.type === "income"), exp = state.entries.filter((e) => e.type === "expense");
  const [y, m] = state.month.split("-").map(Number);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const t = today();
  const daysSoFar = t.slice(0, 7) === state.month ? Number(t.slice(8, 10)) : t.slice(0, 7) > state.month ? dim : 0;
  const avg = daysSoFar ? Math.round(sum.expense / daysSoFar) : 0;
  const { opening, closing } = carry(sum);
  $("tx-stats").innerHTML =
    statCard("Үлдэгдэл", fmt(closing), `Энэ сарын: ${signed(sum.balance)}`, closing < 0 ? "neg" : "bal")
    + statCard("Өмнөх сарын үлдэгдэл", fmt(opening), "Өмнөх саруудаас шилжсэн", opening < 0 ? "neg" : "carry")
    + statCard("Орлого", fmt(sum.income), `${inc.length} гүйлгээ`, "inc")
    + statCard("Зарлага", fmt(sum.expense), `${exp.length} гүйлгээ`, "exp")
    + statCard("Өдрийн дундаж зарлага", daysSoFar ? fmt(avg) : "—", daysSoFar ? `${daysSoFar} хоногоор` : "Ирээдүйн сар");

  // Өдөр бүрийн эцсийн (хуримтлагдсан) үлдэгдэл = өмнөх сарын үлдэгдэл + тухайн өдрийг хүртэлх цэвэр дүн
  const dayEnd = new Map();
  { let run = opening; [...byDay.keys()].sort().forEach((d) => { run += byDay.get(d).reduce((s, e) => s + (e.type === "income" ? e.amount : -e.amount), 0); dayEnd.set(d, run); }); }
  $("tx-table-title").textContent = `${monthLabel(state.month)} · гүйлгээнүүд`;
  $("tx-table-count").textContent = state.entries.length ? `${state.entries.length} гүйлгээ` : "";
  $("tx-table").innerHTML = byDay.size ? `<table class="dtable tx-table">
    <thead><tr><th>Огноо</th><th>Ангилал</th><th>Тайлбар</th><th>Төрөл</th><th class="num">Дүн</th></tr></thead>
    <tbody>${[...byDay].map(([day, list]) => {
      const net = list.reduce((s, e) => s + (e.type === "income" ? e.amount : -e.amount), 0);
      const endBal = dayEnd.get(day);
      return `<tr class="day-row"><td colspan="4">${dayLabel(day)} <span class="caption">· ${fmtDate(day)}, ${weekday(day)}</span><span class="day-bal caption">Өдрийн эцэст үлдэгдэл: <b class="money${endBal < 0 ? " c-expense" : ""}">${fmt(endBal)}</b></span></td><td class="num money">${net > 0 ? "+" : ""}${fmt(net)}</td></tr>`
        + list.map((e) => `<tr class="tx-row ${e.type}" data-id="${esc(e.id)}" tabindex="0" role="button" aria-label="${esc(e.category)} ${fmt(e.amount)} засах">
          <td class="muted">${fmtDate(e.date)}</td><td><b>${esc(e.category)}</b></td><td class="desc">${e.description ? esc(e.description) : `<span class="muted">—</span>`}</td>
          <td><span class="type-tag ${e.type}">${TYPE_LABEL[e.type]}</span></td><td class="num amt">${e.type === "income" ? "+" : "−"}${fmt(e.amount)}</td></tr>`).join("");
    }).join("")}</tbody></table>`
    : `<p class="empty">Энэ сард гүйлгээ алга. «Гүйлгээ нэмэх» товчийг дарна уу.</p>`;

  // Өдөр бүрийн багана график (орлого / зарлага)
  const days = Array.from({ length: dim }, (_, i) => ({ inc: 0, exp: 0, d: i + 1 }));
  for (const e of state.entries) { const d = days[Number(e.date.slice(8, 10)) - 1]; if (d) d[e.type === "income" ? "inc" : "exp"] += e.amount; }
  const max = Math.max(1, ...days.map((d) => Math.max(d.inc, d.exp)));
  $("tx-chart").innerHTML = state.entries.length ? `<div class="chart-bars">${days.map((d) => `
      <div class="cb ${state.month + "-" + pad(d.d) === t ? "is-today" : ""}" title="${d.d}-ны өдөр · Орлого ${fmt(d.inc)} · Зарлага ${fmt(d.exp)}">
        <div class="cb-pair"><i class="ci" data-h="${Math.round((d.inc / max) * 100)}"></i><i class="ce" data-h="${Math.round((d.exp / max) * 100)}"></i></div>
        <span>${d.d === 1 || d.d % 5 === 0 ? d.d : ""}</span></div>`).join("")}</div>
      <div class="chart-legend"><span><i class="ci"></i>Орлого</span><span><i class="ce"></i>Зарлага</span><span class="caption">Хамгийн их: ${fmt(max)}</span></div>`
    : `<p class="empty">Өгөгдөл алга</p>`;
  $("tx-chart").querySelectorAll("i[data-h]").forEach((el) => { el.style.height = (Number(el.dataset.h) ? Math.max(2, Number(el.dataset.h)) : 0) + "%"; });
}
$("tx-table").addEventListener("click", (ev) => {
  const row = ev.target.closest("tr[data-id]");
  if (row) openEntrySheet(state.entries.find((e) => e.id === row.dataset.id));
});
$("tx-table").addEventListener("keydown", (ev) => {
  if (ev.key !== "Enter" && ev.key !== " ") return;
  const row = ev.target.closest("tr[data-id]");
  if (row) { ev.preventDefault(); openEntrySheet(state.entries.find((e) => e.id === row.dataset.id)); }
});

// --- Гүйлгээний sheet ---
const customCats = (type) => { try { return JSON.parse(localStorage.getItem("oz_cats_" + type)) || []; } catch { return []; } };
function rememberCat(type, cat) {
  localStorage.setItem("oz_lastcat_" + type, cat);
  if (!CATS[type].includes(cat)) {
    const list = [cat, ...customCats(type).filter((c) => c !== cat)].slice(0, 8);
    localStorage.setItem("oz_cats_" + type, JSON.stringify(list));
  }
}
function renderChips() {
  const type = state.type;
  const list = [...CATS[type], ...customCats(type).filter((c) => !CATS[type].includes(c))];
  if (state.category && state.category !== "__new__" && !list.includes(state.category)) list.push(state.category);
  $("f-chips").className = "chips " + type;
  $("f-chips").innerHTML = list.map((c) => `<button type="button" class="chip" role="radio" aria-checked="${c === state.category}" data-cat="${esc(c)}">${esc(c)}</button>`).join("")
    + `<button type="button" class="chip add" role="radio" aria-checked="${state.category === "__new__"}" data-cat="__new__">+ Өөр</button>`;
  $("f-custom").classList.toggle("hidden", state.category !== "__new__");
}
$("f-chips").addEventListener("click", (ev) => {
  const c = ev.target.closest(".chip");
  if (!c) return;
  state.category = c.dataset.cat;
  renderChips();
  if (state.category === "__new__") $("f-custom").focus();
});
document.querySelectorAll("#entry-form input[name=type]").forEach((r) => r.addEventListener("change", () => {
  state.type = r.value;
  if (!CATS[state.type].includes(state.category) && !customCats(state.type).includes(state.category))
    state.category = localStorage.getItem("oz_lastcat_" + state.type) || CATS[state.type][0];
  renderChips();
}));

function openEntrySheet(entry) {
  state.editing = entry || null;
  $("entry-error").textContent = "";
  $("entry-title").textContent = entry ? "Гүйлгээ засах" : "Шинэ гүйлгээ";
  $("entry-delete").classList.toggle("hidden", !entry);
  state.type = entry ? entry.type : (localStorage.getItem("oz_lasttype") || "expense");
  document.querySelector(`#entry-form input[name=type][value=${state.type}]`).checked = true;
  state.category = entry ? entry.category : (localStorage.getItem("oz_lastcat_" + state.type) || CATS[state.type][0]);
  $("f-custom").value = "";
  renderChips();
  $("f-amount").value = entry ? fmtNum(entry.amount) : "";
  const t = today();
  setEntryDate(entry ? entry.date : t); // шинэ гүйлгээ: үргэлж өнөөдөр
  $("f-desc").value = entry ? entry.description || "" : "";
  openSheet("entry-sheet");
}

$("entry-form").addEventListener("submit", guarded(async (ev) => {
  ev.preventDefault();
  const category = state.category === "__new__" ? $("f-custom").value.trim() : state.category;
  const body = { type: state.type, date: $("f-date").value, amount: parseAmount($("f-amount").value), category, description: $("f-desc").value.trim() };
  if (!(body.amount > 0)) { $("entry-error").textContent = "Дүнгээ оруулна уу"; return $("f-amount").focus(); }
  if (!body.category) { $("entry-error").textContent = "Ангиллаа сонгоно уу"; return; }
  try {
    if (state.editing) await api(`/entries/${encodeURIComponent(state.editing.id)}`, { method: "PUT", body });
    else await api("/entries", { method: "POST", body });
    rememberCat(body.type, body.category);
    localStorage.setItem("oz_lasttype", body.type);
    closeSheet("entry-sheet");
    toast(state.editing ? "Хадгаллаа" : "Нэмлээ");
    const m = body.date.slice(0, 7);
    if (m !== state.month) setMonth(m); else load();
  } catch (e) { $("entry-error").textContent = e.message; }
}));
$("entry-delete").addEventListener("click", guarded(async () => {
  try {
    const r = await api(`/entries/${encodeURIComponent(state.editing.id)}`, { method: "DELETE" });
    closeSheet("entry-sheet"); load(); undoToast(r.undoToken, load);
  } catch (e) { $("entry-error").textContent = e.message; }
}));

// ================= Зээл =================
async function loadLoans() {
  const seq = ++loanSeq;
  try {
    const data = await api(`/loans?today=${today()}`);
    if (seq !== loanSeq) return;
    loanState.loans = data.loans;
    renderLoans(data.summary);
  } catch (e) { toast(e.message); }
}

function sortLoans(loans) {
  const rank = (l) => (l.calc.fullyPaid ? 2 : l.calc.overdue ? 0 : 1);
  return [...loans].sort((a, b) =>
    rank(a) - rank(b) || String(a.calc.nextDueDate || "9999").localeCompare(String(b.calc.nextDueDate || "9999")) || a.lender.localeCompare(b.lender));
}

function renderLoans(sum) {
  loanState.summary = sum;
  $("l-remaining").textContent = fmt(sum.totalRemaining);
  $("l-remaining").classList.toggle("is-overdue", sum.overdueCount > 0);
  $("l-due-label").textContent = `${Number(today().slice(5, 7))}-р сард төлөх`;
  $("l-due").textContent = fmt(sum.dueThisMonth);
  $("l-active").textContent = String(sum.activeCount);
  $("l-overdue").classList.toggle("hidden", !sum.overdueCount);
  $("l-overdue").textContent = sum.overdueCount ? `${sum.overdueCount} зээлийн төлбөр хугацаа хэтэрсэн: ${fmt(sum.overdueAmount)}` : "";

  const box = $("loans");
  const groups = loanGroups();
  if (loanState.group && !groups.some((g) => g.key === loanState.group)) loanState.group = null; // бүлэг хоосорсон
  $("loans-back").classList.toggle("hidden", !loanState.group || currentTab !== "loans");
  renderLoansDesktop(sum, groups);
  if (!loanState.loans.length) { box.innerHTML = `<div class="card"><p class="empty">Зээл нэмэхийн тулд «+» товчийг дарна уу.</p></div>`; return; }
  const g = loanState.group && groups.find((x) => x.key === loanState.group);
  if (!g) {
    // Апп тус бүр нэг карт: нэр, зээлийн тоо, нийт үлдэгдэл, хамгийн ойрын төлөлт
    box.innerHTML = `<h2 class="section-title">Апп / байгууллагаар · ойрын төлөлт эхэнд</h2>` + groups.map((x) => `
      <button type="button" class="card loan-group app-c ${x.overdue ? "overdue" : ""}" data-group="${esc(x.key)}" data-color="${x.color}" aria-label="${esc(x.name)}: ${x.loans.length} зээл, үлдэгдэл ${fmt(x.remaining)}${x.due.text ? ", " + x.due.text : ""}">
        <div class="lg-head">${avatar(x.name)}<h3>${esc(x.name)}</h3><span class="badge">${x.loans.length} зээл</span><span class="chev" aria-hidden="true">›</span></div>
        <div class="rem-row"><div class="loan-rem">${fmt(x.remaining)}</div>${duePill(x.due)}</div>
        ${groupNextHtml(x)}
        <span class="lg-loans d-only">${x.loans.map((l) => `<span class="lg-loan"><span class="n">${esc(l.lender)}</span><span class="d">${l.calc.fullyPaid ? "Төлөгдсөн" : fmtDate(l.calc.nextDueDate)}</span><b>${fmt(l.calc.fullyPaid ? 0 : l.calc.nextDueAmount)}</b></span>`).join("")}</span>
      </button>`).join("");
    applyAppColors(box);
    return;
  }
  box.innerHTML = `
    <section class="card group-head app-c ${g.overdue ? "overdue" : ""}" data-color="${g.color}">
      <div class="lg-head">${avatar(g.name)}<h3>${esc(g.name)}</h3><span class="badge">${g.loans.length} зээл</span></div>
      <div class="rem-row"><div class="loan-rem">${fmt(g.remaining)}</div>${duePill(g.due)}</div>
      ${groupNextHtml(g)}
    </section>`
    + g.loans.map((l) => loanCardHtml(l, g.color)).join("")
    + `<button type="button" class="btn secondary block group-add" data-gadd="1">+ ${esc(g.name)}: шинэ зээл нэмэх</button>`;
  box.querySelectorAll(".progress i[data-w]").forEach((el) => { el.style.width = el.dataset.w + "%"; });
  applyAppColors(box);
}
// CSP (style-src 'self') inline style attribute-ийг хориглодог тул өнгийг CSSOM-оор онооно
function applyAppColors(root) {
  root.querySelectorAll("[data-color]").forEach((el) => el.style.setProperty("--app-c", el.dataset.color));
}

// Компьютер: 4 үзүүлэлт + бүх зээлийн ирэх төлөлтүүдийн хүснэгт (огноогоор, сар бүрийн нийлбэртэй)
function upcomingRows(groups) {
  const t = today(), rows = [];
  for (const g of groups) for (const l of g.loans) for (const x of l.calc.installments || []) {
    const left = x.amount - x.paid;
    if (left <= 0) continue;
    rows.push({ date: x.date, left, late: x.date < t, g, l, idx: x.index, partial: x.paid > 0 });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.g.name.localeCompare(b.g.name) || a.l.lender.localeCompare(b.l.lender));
}
function renderLoansDesktop(sum, groups) {
  const t = today(), in30 = addDays(t, 30);
  const all = upcomingRows(groups);
  const soon = all.filter((r) => r.date <= in30);
  const soonSum = soon.reduce((s, r) => s + r.left, 0);
  const next = all.find((r) => !r.late);
  $("loan-stats").innerHTML =
    statCard("Нийт үлдэгдэл өр", fmt(sum.totalRemaining), `${groups.length} апп`, sum.overdueCount ? "neg" : "")
    + statCard(`${Number(t.slice(5, 7))}-р сард төлөх`, fmt(sum.dueThisMonth), sum.overdueAmount ? `Хэтэрсэн ${fmt(sum.overdueAmount)} орсон` : "Энэ сарын үлдсэн төлөлт", "exp")
    + statCard("Ойрын 30 хоногт", fmt(soonSum), `${soon.length} төлөлт${sum.overdueAmount ? " · хэтэрсэн орсон" : ""}`, "warn")
    + statCard("Идэвхтэй зээл", String(sum.activeCount), next ? `Дараагийнх: ${fmtDate(next.date)} · ${fmt(next.left)}` : "Ирэх төлөлт алга");

  const g = loanState.group && groups.find((x) => x.key === loanState.group);
  const rows = g ? all.filter((r) => r.g.key === g.key) : all;
  $("up-title").textContent = g ? `${g.name} · төлөлтүүд` : "Ойрын төлөлтүүд";
  $("up-sub").textContent = rows.length ? `${rows.length} төлөлт · ${fmt(rows.reduce((s, r) => s + r.left, 0))}` : "";
  if (!rows.length) { $("upcoming").innerHTML = `<p class="empty">${loanState.loans.length ? "Төлөх төлөлт алга" : "Зээл алга"}</p>`; return; }
  const byMonth = new Map();
  for (const r of rows) { const k = r.late ? "late" : r.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(r); }
  $("upcoming").innerHTML = `<table class="dtable up-table"><thead><tr><th class="c-date">Огноо</th><th>Апп · зээл</th><th class="num">Дүн</th></tr></thead>`
    + [...byMonth].map(([k, list]) => `<tbody>
      <tr class="month-row ${k === "late" ? "late" : ""}"><th colspan="2" scope="rowgroup">${k === "late" ? "Хугацаа хэтэрсэн" : monthLabel(k)} <span class="mr-n">· ${list.length} төлөлт</span></th><th class="num money">Нийт ${fmt(list.reduce((s, r) => s + r.left, 0))}</th></tr>
      ${list.map((r) => `<tr class="up-row app-row" data-color="${r.g.color}" data-ugroup="${esc(r.g.key)}" tabindex="0" role="button" aria-label="${esc(r.g.name)} · ${esc(r.l.lender)} · ${fmtDate(r.date)} · ${fmt(r.left)}">
        <td class="c-date"><b class="money">${fmtDate(r.date)}</b><span class="sub2">${weekday(r.date)}</span></td>
        <td class="c-loan"><span class="up-app"><span class="mini-dot"></span>${esc(r.g.name)}</span><span class="sub2">${esc(r.l.lender)} · ${r.idx}/${r.l.termMonths}-р төлөлт${r.partial ? " · дутуу" : ""}</span></td>
        <td class="num c-amt"><b class="money">${fmt(r.left)}</b>${duePill(dueInfo(r.date))}</td></tr>`).join("")}</tbody>`).join("") + `</table>`;
  applyAppColors($("upcoming"));
}
const upcomingOpen = (ev) => {
  const row = ev.target.closest("tr[data-ugroup]");
  if (!row || loanState.group === row.dataset.ugroup) return;
  if (loanState.group) { loanState.group = row.dataset.ugroup; try { history.replaceState({ ozGroup: row.dataset.ugroup }, ""); } catch {} loadLoansCached(); window.scrollTo(0, 0); }
  else openGroup(row.dataset.ugroup);
};
$("upcoming").addEventListener("click", upcomingOpen);
$("upcoming").addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); upcomingOpen(ev); } });

function loanGroups() {
  const map = new Map();
  for (const l of loanState.loans) {
    const name = groupName(l), key = groupKey(name);
    if (!map.has(key)) map.set(key, { key, name, loans: [] });
    map.get(key).loans.push(l);
  }
  const groups = [...map.values()].map((g) => {
    const loans = sortLoans(g.loans);
    const active = loans.filter((l) => !l.calc.fullyPaid);
    const nextDate = active.map((l) => l.calc.nextDueDate).filter(Boolean).sort()[0] || null;
    const overdue = loans.some((l) => l.calc.overdue);
    return {
      ...g, loans, color: appColor(g.key),
      due: dueInfo(nextDate, { overdue, paid: active.length === 0 }),
      remaining: loans.reduce((s, l) => s + l.calc.remaining, 0),
      overdue: loans.some((l) => l.calc.overdue),
      overdueAmount: loans.reduce((s, l) => s + l.calc.overdueAmount, 0),
      fullyPaid: active.length === 0,
      nextDate,
      nextAmount: active.filter((l) => l.calc.nextDueDate === nextDate).reduce((s, l) => s + l.calc.nextDueAmount, 0),
    };
  });
  const rank = (g) => (g.fullyPaid ? 2 : g.overdue ? 0 : 1);
  return groups.sort((a, b) => rank(a) - rank(b) || String(a.nextDate || "9999").localeCompare(String(b.nextDate || "9999")) || a.name.localeCompare(b.name));
}
function groupNextHtml(g) {
  if (g.fullyPaid) return `<p class="loan-next"><span class="badge green">Бүгд төлөгдсөн</span></p>`;
  return `<p class="loan-next">Дараагийн төлөлт: <b>${fmtDate(g.nextDate)} · ${fmt(g.nextAmount)}</b></p>`
    + (g.overdue ? `<p class="loan-overdue-amt">Хугацаа хэтэрсэн: ${fmt(g.overdueAmount)}</p>` : "");
}
function currentGroupName() {
  if (!loanState.group) return "";
  const l = loanState.loans.find((x) => groupKey(groupName(x)) === loanState.group);
  return l ? groupName(l) : "";
}
function openGroup(key) {
  loanState.listScroll = window.scrollY;
  loanState.group = key;
  try { history.pushState({ ozGroup: key }, ""); } catch {}
  loadLoansCached();
  window.scrollTo(0, 0);
  $("loans-back").focus({ preventScroll: true });
}
function closeGroup(fromPop) {
  if (!loanState.group) return;
  if (!fromPop && history.state && history.state.ozGroup) { history.back(); return; } // popstate дуудагдана
  loanState.group = null;
  loadLoansCached();
  window.scrollTo(0, loanState.listScroll || 0);
}
window.addEventListener("popstate", (ev) => {
  const key = ev.state && ev.state.ozGroup;
  if (key) { if (loanState.group !== key) { loanState.group = key; loadLoansCached(); window.scrollTo(0, 0); } }
  else closeGroup(true);
});
$("loans-back").addEventListener("click", () => closeGroup(false));

function installmentsHtml(l) {
  const list = l.calc.installments || [];
  if (!list.length || list.length > 36) return "";
  const t = today();
  return `<div class="full sched-list"><span>Төлөлтийн хуваарь</span><ol>${list.map((x) => {
    const st = x.paid >= x.amount ? `<em class="ok">Төлсөн</em>`
      : x.date < t ? `<em class="bad">Хэтэрсэн${x.paid ? ` · ${fmt(x.amount - x.paid)} дутуу` : ""}</em>`
      : x.paid ? `<em>${fmt(x.paid)} төлсөн</em>` : "";
    return `<li><i>${x.index}.</i><span class="d">${fmtDate(x.date)}</span><b>${fmt(x.amount)}</b>${st}</li>`;
  }).join("")}</ol></div>`;
}

function loanCardHtml(l, color) {
    const c = l.calc;
    const pct = c.scheduledTotal ? Math.min(100, Math.round((c.paidTotal / c.scheduledTotal) * 100)) : 0;
    const badge = c.fullyPaid ? `<span class="badge green">Төлөгдсөн</span>` : c.overdue ? `<span class="badge red">Хугацаа хэтэрсэн</span>` : "";
    const open = loanState.open.has(l.id), hist = loanState.hist.has(l.id);
    const pays = (l.payments || []).slice().reverse().map((p) => `
      <button class="row" data-pay-view="${esc(l.id)}|${esc(p.id)}">
        <div class="main"><div class="title">${fmtDate(p.date)}</div>
          <div class="sub">${p.principal != null ? `үндсэн ${fmt(p.principal)} · хүү ${fmt(p.interest)}` : "нийт дүн"}${p.expenseId ? " · зарлагад орсон" : ""}</div></div>
        <div class="amt">${fmt(p.amount)}</div>
      </button>`).join("");
    return `<div class="card loan ${color ? "app-c" : ""} ${c.overdue ? "overdue" : ""}" ${color ? `data-color="${color}"` : ""}>
      <div class="loan-head"><h3>${esc(l.lender)}</h3>${badge}</div>
      <div class="rem-row"><div class="loan-rem">${fmt(c.remaining)}</div>${c.fullyPaid || c.overdue ? "" : duePill(dueInfo(c.nextDueDate))}</div>
      <p class="loan-next">${c.fullyPaid ? "Бүрэн төлөгдсөн" : `Дараагийн төлөлт: <b>${fmtDate(c.nextDueDate)} · ${fmt(c.nextDueAmount)}</b>`}</p>
      <div class="progress-row"><div class="progress"><i data-w="${pct}"></i></div><span class="caption">${c.coveredInstallments}/${l.termMonths} сар</span></div>
      ${c.fullyPaid ? "" : c.overdue
        ? `<p class="loan-overdue-amt">Хэтэрсэн дүн: ${fmt(c.overdueAmount)}</p><button class="btn danger-solid block" data-pay="${esc(l.id)}" data-amt="${c.overdueAmount}">Төлбөр бүртгэх</button>`
        : `<button class="btn secondary block" data-pay="${esc(l.id)}">Төлбөр бүртгэх</button>`}
      <div class="loan-tools">
        <button class="btn text more-btn" data-more="${esc(l.id)}" aria-expanded="${open}">Дэлгэрэнгүй ${open ? "▴" : "▾"}</button>
        <div class="right">
          <button class="icon-btn" data-hist="${esc(l.id)}" aria-label="Төлбөрийн түүх" aria-expanded="${hist}">${ICON.clock}</button>
          <button class="icon-btn" data-ledit="${esc(l.id)}" aria-label="Зээл засах">${ICON.edit}</button>
        </div>
      </div>
      <div class="kv ${open ? "" : "hidden"}">
        <div><span>Зээлийн дүн</span><b>${fmt(l.principal)}</b></div>
        <div><span>Сарын хүү</span><b>${fmtRate(l.monthlyRate)}%</b></div>
        <div><span>${c.customSchedule ? "Төлөлтийн дүн" : "Сарын төлбөр"}</span><b>${c.customSchedule ? "Төлөлт бүр өөр" : fmt(l.monthlyPayment)}</b></div>
        <div><span>Төлөх өдөр</span><b>Сар бүрийн ${l.paymentDay}</b></div>
        <div><span>Төлсөн</span><b>${fmt(c.paidTotal)}</b></div>
        <div><span>Нийт төлөх (хуваарь)</span><b>${fmt(c.scheduledTotal)}</b></div>
        <div><span>Эхэлсэн</span><b>${fmtDate(l.startDate)}</b></div>
        <div><span>Дуусах</span><b>${fmtDate(c.endDate)}</b></div>
        ${c.principalRemaining != null ? `<div><span>Үндсэн зээлийн үлдэгдэл</span><b>${fmt(c.principalRemaining)}</b></div><div><span>Төлсөн хүү</span><b>${fmt(c.interestPaid)}</b></div>` : ""}
        ${installmentsHtml(l)}
        ${l.note ? `<div class="full"><span>Тэмдэглэл</span><b>${esc(l.note)}</b></div>` : ""}
      </div>
      <div class="payments ${hist ? "" : "hidden"}">${pays || `<p class="empty">Төлбөр бүртгээгүй</p>`}</div>
    </div>`;
}
$("loan-info").addEventListener("click", () => openSheet("info-sheet"));

$("loans").addEventListener("click", (ev) => {
  const t = ev.target.closest("button");
  if (!t) return;
  const find = (id) => loanState.loans.find((l) => l.id === id);
  const toggle = (set, id) => { set.has(id) ? set.delete(id) : set.add(id); loadLoansCached(); };
  if (t.dataset.group) openGroup(t.dataset.group);
  else if (t.dataset.gadd) openLoanSheet(null, currentGroupName());
  else if (t.dataset.pay) openPaySheet(find(t.dataset.pay), t.dataset.amt ? Number(t.dataset.amt) : null);
  else if (t.dataset.ledit) openLoanSheet(find(t.dataset.ledit));
  else if (t.dataset.more) toggle(loanState.open, t.dataset.more);
  else if (t.dataset.hist) toggle(loanState.hist, t.dataset.hist);
  else if (t.dataset.payView) {
    const [lid, pid] = t.dataset.payView.split("|");
    const loan = find(lid);
    openPayView(loan, loan.payments.find((p) => p.id === pid));
  }
});
function loadLoansCached() { if (loanState.summary) renderLoans(loanState.summary); }

// --- Зээлийн sheet ---
function updateLoanAuto() {
  const P = parseAmount($("ln-principal").value), r = parseDecimal($("ln-rate").value), n = parseAmount($("ln-term").value);
  const a = P > 0 && n > 0 && r >= 0 ? annuity(P, r, n) : 0;
  if (loanState.autoPay) {
    $("ln-payment").value = a ? fmtNum(a) : "";
    $("ln-payment-help").textContent = a ? "Annuity (тэнцүү төлбөр)-аар автоматаар бодсон. Гэрээнийхээ дүнгээр засаж болно." : "Дүн, хүү, хугацааг оруулбал сарын төлбөрийг автоматаар бодно.";
  } else {
    $("ln-payment-help").innerHTML = a ? `Гараар оруулсан. Annuity-аар: <b class="money">${fmt(a)}</b> · <button type="button" class="btn text" id="ln-reauto">Дахин бодох</button>` : "Гараар оруулсан.";
    const b = $("ln-reauto");
    if (b) b.addEventListener("click", () => { loanState.autoPay = true; updateLoanAuto(); });
  }
}
["ln-principal", "ln-rate", "ln-term"].forEach((id) => $(id).addEventListener("input", updateLoanAuto));
$("ln-payment").addEventListener("input", () => { loanState.autoPay = false; updateLoanAuto(); });
$("ln-day").addEventListener("input", () => { loanState.autoDay = false; renderSched(); });

// --- Төлөлт бүр өөр дүнтэй (хуваарь) ---
function readSchedInputs() {
  $("ln-sched").querySelectorAll("input[data-k]").forEach((el) => { loanState.schedVals[Number(el.dataset.k)] = el.value; });
}
function schedTotal() {
  let sum = 0, missing = 0;
  $("ln-sched").querySelectorAll("input[data-k]").forEach((el) => { const v = parseAmount(el.value); v > 0 ? (sum += v) : missing++; });
  return { sum, missing };
}
function updateSchedHelp() {
  const { sum, missing } = schedTotal();
  $("ln-sched-help").textContent = missing ? `${missing} төлөлтийн дүн хоосон байна` : `Нийт төлөх: ${fmt(sum)}`;
}
function renderSched() {
  const on = $("ln-sched-on").checked;
  readSchedInputs();
  const box = $("ln-sched"), help = $("ln-sched-help");
  box.classList.toggle("hidden", !on); help.classList.toggle("hidden", !on);
  if (!on) { box.innerHTML = ""; return; }
  const n = parseAmount($("ln-term").value), start = $("ln-start").value, day = parseAmount($("ln-day").value);
  if (!(n >= 1)) { box.innerHTML = ""; help.textContent = "Эхлээд хугацааг (сар) оруулна уу."; return; }
  if (n > SCHED_MAX) { box.innerHTML = ""; help.textContent = `${SCHED_MAX}-аас олон төлөлттэй бол төлөлт бүрийн дүнг оруулах боломжгүй.`; return; }
  const mp = $("ln-payment").value;
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(start) && day >= 1 && day <= 31;
  box.innerHTML = Array.from({ length: n }, (_, k) => `
    <div class="sched-row"><label for="ln-s-${k}">${k + 1}-р төлөлт${okDate ? ` · ${fmtDate(loanDueDate(start, day, k + 1))}` : ""}</label>
      <input type="text" id="ln-s-${k}" data-k="${k}" inputmode="numeric" class="money" autocomplete="off" value="${esc(loanState.schedVals[k] ?? mp)}"></div>`).join("");
  box.querySelectorAll("input[data-k]").forEach((el) => { moneyInput(el); el.addEventListener("input", updateSchedHelp); });
  updateSchedHelp();
}
$("ln-sched-on").addEventListener("change", renderSched);
$("ln-term").addEventListener("input", renderSched);

function renderAppChips() {
  const cur = groupKey($("ln-app").value || "");
  const names = loanGroups().map((g) => g.name);
  $("ln-app-list").innerHTML = names.map((n) => `<option value="${esc(n)}"></option>`).join("");
  $("ln-app-chips").innerHTML = names.map((n) => `<button type="button" class="chip small" aria-pressed="${groupKey(n) === cur && cur !== ""}" data-app="${esc(n)}">${esc(n)}</button>`).join("");
  $("ln-app-chips").classList.toggle("hidden", !names.length);
}
$("ln-app-chips").addEventListener("click", (ev) => {
  const c = ev.target.closest("[data-app]");
  if (!c) return;
  $("ln-app").value = c.dataset.app;
  renderAppChips();
});
$("ln-app").addEventListener("input", renderAppChips);

function openLoanSheet(loan, appName) {
  loanState.editing = loan || null;
  $("loan-form").reset();
  $("loan-error").textContent = "";
  $("loan-title").textContent = loan ? "Зээл засах" : "Зээл нэмэх";
  $("loan-delete").classList.toggle("hidden", !loan);
  const t = today();
  $("ln-app").value = loan ? (loan.app || groupName(loan)) : (appName || "");
  renderAppChips();
  $("ln-lender").value = loan?.lender || "";
  $("ln-principal").value = loan ? fmtNum(loan.principal) : "";
  $("ln-rate").value = loan ? fmtRate(loan.monthlyRate) : "";
  $("ln-term").value = loan?.termMonths || "";
  $("ln-payment").value = loan ? fmtNum(loan.monthlyPayment) : "";
  $("ln-note").value = loan?.note || "";
  loanState.autoPay = !loan;   // засах үед хадгалсан төлбөрийг өөрчлөхгүй
  loanState.autoDay = !loan;
  const hasSched = Array.isArray(loan?.schedule) && loan.schedule.length === loan.termMonths;
  loanState.schedVals = hasSched ? loan.schedule.map(fmtNum) : [];
  $("ln-sched").innerHTML = "";
  $("ln-sched-on").checked = hasSched;
  setLoanStart(loan?.startDate || t);
  $("ln-day").value = loan?.paymentDay || Number(t.slice(8, 10));
  updateLoanAuto();
  renderSched();
  openSheet("loan-sheet");
}

$("loan-form").addEventListener("submit", guarded(async (ev) => {
  ev.preventDefault();
  const body = {
    app: $("ln-app").value.trim().replace(/\s+/g, " "),
    lender: $("ln-lender").value.trim(),
    principal: parseAmount($("ln-principal").value),
    monthlyRate: parseDecimal($("ln-rate").value),
    startDate: $("ln-start").value,
    termMonths: parseAmount($("ln-term").value),
    monthlyPayment: parseAmount($("ln-payment").value),
    paymentDay: parseAmount($("ln-day").value),
    note: $("ln-note").value.trim(),
    schedule: null,
  };
  if ($("ln-sched-on").checked) {
    const els = [...$("ln-sched").querySelectorAll("input[data-k]")];
    if (!els.length) { $("loan-error").textContent = $("ln-sched-help").textContent || "Төлөлт бүрийн дүнг оруулна уу"; return; }
    body.schedule = els.map((el) => parseAmount(el.value));
    if (body.schedule.some((v) => !(v > 0))) { $("loan-error").textContent = "Төлөлт бүрийн дүнг оруулна уу"; return; }
  }
  try {
    if (loanState.editing) await api(`/loans/${loanState.editing.id}`, { method: "PUT", body });
    else await api("/loans", { method: "POST", body });
    closeSheet("loan-sheet");
    toast(loanState.editing ? "Хадгаллаа" : "Зээл нэмлээ");
    loadLoans();
  } catch (e) { $("loan-error").textContent = e.message; }
}));
$("loan-delete").addEventListener("click", guarded(async () => {
  try {
    const r = await api(`/loans/${loanState.editing.id}`, { method: "DELETE" });
    closeSheet("loan-sheet"); loadLoans(); undoToast(r.undoToken, loadLoans);
  } catch (e) { $("loan-error").textContent = e.message; }
}));

// --- Төлбөр бүртгэх ---
function openPaySheet(loan, amount) {
  loanState.payLoan = loan;
  $("pay-form").reset();
  $("pay-error").textContent = "";
  $("pay-lender").textContent = `${loan.lender} · дараагийн төлөлт ${fmtDate(loan.calc.nextDueDate)}`;
  $("pm-amount").value = fmtNum(amount || loan.calc.nextDueAmount || loan.monthlyPayment);
  setPayDate(today());
  $("pm-expense").checked = true;
  $("pm-split-wrap").classList.add("hidden");
  openSheet("pay-sheet");
}
function suggestSplit() {
  const l = loanState.payLoan;
  const amt = parseAmount($("pm-amount").value) || 0;
  const base = l.calc.principalRemaining ?? l.principal;
  const interest = Math.min(amt, Math.round(base * l.monthlyRate / 100));
  $("pm-interest").value = fmtNum(interest);
  $("pm-principal").value = fmtNum(Math.max(0, amt - interest));
}
$("pm-split").addEventListener("change", () => {
  $("pm-split-wrap").classList.toggle("hidden", !$("pm-split").checked);
  if ($("pm-split").checked) suggestSplit();
});
$("pm-amount").addEventListener("input", () => { if ($("pm-split").checked) suggestSplit(); });
$("pm-interest").addEventListener("input", () => {
  const a = parseAmount($("pm-amount").value), i = parseAmount($("pm-interest").value);
  if (a > 0 && i >= 0 && i <= a) $("pm-principal").value = fmtNum(a - i);
});
$("pay-form").addEventListener("submit", guarded(async (ev) => {
  ev.preventDefault();
  const split = $("pm-split").checked;
  const body = {
    date: $("pm-date").value, amount: parseAmount($("pm-amount").value),
    principal: split ? parseAmount($("pm-principal").value) : null,
    interest: split ? parseAmount($("pm-interest").value) : null,
    note: $("pm-note").value.trim(), addExpense: $("pm-expense").checked,
  };
  if (!(body.amount > 0)) return ($("pay-error").textContent = "Дүнгээ оруулна уу");
  if (split && (isNaN(body.principal) || isNaN(body.interest))) return ($("pay-error").textContent = "Үндсэн болон хүүгийн дүнг оруулна уу");
  try {
    await api(`/loans/${loanState.payLoan.id}/payments`, { method: "POST", body });
    closeSheet("pay-sheet");
    toast(body.addExpense ? "Бүртгэж, зарлагад нэмлээ" : "Төлбөр бүртгэлээ");
    loadLoans();
  } catch (e) { $("pay-error").textContent = e.message; }
}));

// --- Төлбөрийн дэлгэрэнгүй + устгах ---
function openPayView(loan, p) {
  loanState.viewPay = { loan, p };
  $("pmview-title").textContent = `${loan.lender} · төлбөр`;
  $("pmview-body").innerHTML = `
    <div><dt>Огноо</dt><dd>${fmtDate(p.date)}</dd></div>
    <div><dt>Дүн</dt><dd>${fmt(p.amount)}</dd></div>
    ${p.principal != null ? `<div><dt>Үндсэн</dt><dd>${fmt(p.principal)}</dd></div><div><dt>Хүү</dt><dd>${fmt(p.interest)}</dd></div>` : ""}
    <div class="full"><dt>Зарлага</dt><dd>${p.expenseId ? "Гүйлгээнд «Зээлийн төлбөр»-өөр орсон" : "Зарлагад нэмээгүй"}</dd></div>
    ${p.note ? `<div class="full"><dt>Тэмдэглэл</dt><dd>${esc(p.note)}</dd></div>` : ""}`;
  openSheet("pmview-sheet");
}
$("pmview-delete").addEventListener("click", guarded(async () => {
  const { loan, p } = loanState.viewPay;
  try {
    const r = await api(`/loans/${loan.id}/payments/${p.id}`, { method: "DELETE" });
    closeSheet("pmview-sheet"); loadLoans(); undoToast(r.undoToken, loadLoans);
  } catch (e) { toast(e.message); }
}));

// ================= Эхлэл =================
(async () => {
  // Апп нээх бүрт ОДООГИЙН сараас эхэлнэ (өмнө нь localStorage-д хадгалсан сүүлд үзсэн сар үлдэж байсан)
  localStorage.removeItem("oz_month");
  state.month = sessionStorage.getItem("oz_month") || today().slice(0, 7);
  $("month-label").textContent = monthLabel(state.month);
  let authed = false;
  try { authed = (await api("/session")).authed === true; } catch {}
  if (authed) { showApp(); switchTab(localStorage.getItem("oz_tab") || "tx"); }
  else showLogin();
})();
