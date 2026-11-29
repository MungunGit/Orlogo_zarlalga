"use strict";
const CATEGORIES = ["Цалин", "Борлуулалт", "Хоол", "Түрээс", "Тээвэр", "Цахилгаан/Ус", "Маркетинг", "Зээлийн төлбөр", "Бусад"];
const CUSTOM = "__custom__";
const TYPE_LABEL = { income: "Орлого", expense: "Зарлага" };
const $ = (id) => document.getElementById(id);

const state = { month: "", entries: [], editingId: null };

const fmt = (n) => (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-US") + "₮";
const parseAmount = (s) => {
  const digits = String(s).replace(/[^\d]/g, "");
  return digits ? Number(digits) : NaN;
};
const pad = (n) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, opts = {}) {
  const res = await fetch("/api" + path, {
    method: opts.method || "GET",
    headers: opts.body ? { "content-type": "application/json" } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401 && path !== "/login") { showLogin(); throw new Error(data.error || "Нэвтрээгүй байна"); }
  if (!res.ok) throw new Error(data.error || "Алдаа гарлаа");
  return data;
}

function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 2200);
}

function showLogin() { $("app-view").classList.add("hidden"); $("login-view").classList.remove("hidden"); $("password").focus(); }
function showApp() { $("login-view").classList.add("hidden"); $("app-view").classList.remove("hidden"); }

function fillCategories(selected) {
  const sel = $("f-category");
  const known = CATEGORIES.includes(selected) || !selected;
  sel.innerHTML = CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("") +
    `<option value="${CUSTOM}">+ Өөр ангилал…</option>`;
  sel.value = known ? (selected || CATEGORIES[0]) : CUSTOM;
  $("f-custom").value = known ? "" : selected;
  $("custom-wrap").classList.toggle("hidden", sel.value !== CUSTOM);
}

function resetForm() {
  state.editingId = null;
  $("entry-form").reset();
  document.querySelector('input[name=type][value=expense]').checked = true;
  const t = today();
  $("f-date").value = t.slice(0, 7) === state.month ? t : state.month + "-01";
  fillCategories("");
  $("form-title").textContent = "Шинэ бичлэг";
  $("save-btn").textContent = "Нэмэх";
  $("cancel-edit").classList.add("hidden");
  $("form-error").textContent = "";
}

function startEdit(id) {
  const e = state.entries.find((x) => x.id === id);
  if (!e) return;
  state.editingId = id;
  document.querySelector(`input[name=type][value=${e.type}]`).checked = true;
  $("f-date").value = e.date;
  $("f-amount").value = e.amount.toLocaleString("en-US");
  fillCategories(e.category);
  $("f-desc").value = e.description || "";
  $("form-title").textContent = "Бичлэг засах";
  $("save-btn").textContent = "Хадгалах";
  $("cancel-edit").classList.remove("hidden");
  $("entry-form").scrollIntoView({ behavior: "smooth", block: "start" });
}

function render(summary) {
  $("t-income").textContent = fmt(summary.income);
  $("t-expense").textContent = fmt(summary.expense);
  $("t-balance").textContent = fmt(summary.balance);
  $("t-balance").style.color = summary.balance < 0 ? "var(--expense)" : "var(--text)";
  $("count").textContent = summary.count ? `(${summary.count})` : "";

  const list = $("entries");
  if (!state.entries.length) list.innerHTML = `<p class="empty">Энэ сард бичлэг алга.</p>`;
  else list.innerHTML = [...state.entries].reverse().map((e) => `
    <li class="entry ${e.type}">
      <div class="main">
        <div class="cat">${esc(e.category)}</div>
        <div class="meta">${esc(e.date)} · ${TYPE_LABEL[e.type]}${e.description ? " · " + esc(e.description) : ""}</div>
      </div>
      <div class="amt">${e.type === "income" ? "+" : "−"}${fmt(e.amount)}</div>
      <div class="btns">
        <button class="btn small" data-edit="${esc(e.id)}">Засах</button>
        <button class="btn small danger" data-del="${esc(e.id)}">Устгах</button>
      </div>
    </li>`).join("");

  const groups = ["income", "expense"].map((type) => {
    const rows = summary.byCategory.filter((r) => r.type === type);
    if (!rows.length) return "";
    const total = type === "income" ? summary.income : summary.expense;
    return `<div class="bd-group ${type}"><h3>${TYPE_LABEL[type]}</h3>` + rows.map((r) => {
      const pct = total ? Math.round((r.total / total) * 100) : 0;
      return `<div class="bd-row"><span>${esc(r.category)} <span class="muted">${pct}%</span></span><strong>${fmt(r.total)}</strong><div class="bar"><i data-w="${pct}"></i></div></div>`;
    }).join("") + `</div>`;
  }).join("");
  $("breakdown").innerHTML = groups || `<p class="empty">Мэдээлэл алга.</p>`;
}

// CSP inline style хориглодог тул bar өргөнийг JS (CSSOM)-ээр тавина
function applyBars() {
  document.querySelectorAll(".bar i[data-w]").forEach((el) => { el.style.width = el.dataset.w + "%"; });
}

async function load() {
  try {
    const data = await api(`/entries?month=${state.month}`);
    state.entries = data.entries;
    render(data.summary);
    applyBars();
  } catch (e) { toast(e.message); }
}

function setMonth(m) {
  state.month = m;
  $("month").value = m;
  localStorage.setItem("oz_month", m);
  resetForm();
  load();
}
function shiftMonth(delta) {
  const [y, m] = state.month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
}

// --- Үйлдлүүд ---
$("login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("login-error").textContent = "";
  try {
    await api("/login", { method: "POST", body: { password: $("password").value } });
    $("password").value = "";
    showApp(); setMonth(state.month || today().slice(0, 7));
  } catch (e) { $("login-error").textContent = e.message; }
});

$("logout").addEventListener("click", async () => {
  try { await api("/logout", { method: "POST" }); } catch {}
  state.entries = []; showLogin();
});

$("f-category").addEventListener("change", () => {
  const custom = $("f-category").value === CUSTOM;
  $("custom-wrap").classList.toggle("hidden", !custom);
  if (custom) $("f-custom").focus();
});

$("f-amount").addEventListener("input", (ev) => {
  const n = parseAmount(ev.target.value);
  ev.target.value = isNaN(n) ? "" : n.toLocaleString("en-US");
});

$("entry-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("form-error").textContent = "";
  const catSel = $("f-category").value;
  const body = {
    type: document.querySelector("input[name=type]:checked").value,
    date: $("f-date").value,
    amount: parseAmount($("f-amount").value),
    category: catSel === CUSTOM ? $("f-custom").value.trim() : catSel,
    description: $("f-desc").value.trim(),
  };
  if (!body.amount || body.amount <= 0) return ($("form-error").textContent = "Дүнгээ зөв оруулна уу");
  if (!body.category) return ($("form-error").textContent = "Ангиллын нэр оруулна уу");
  try {
    if (state.editingId) {
      await api(`/entries/${encodeURIComponent(state.editingId)}`, { method: "PUT", body });
      toast("Хадгаллаа");
    } else {
      await api("/entries", { method: "POST", body });
      toast("Нэмлээ");
    }
    const m = body.date.slice(0, 7);
    if (m !== state.month) setMonth(m); else { resetForm(); load(); }
  } catch (e) { $("form-error").textContent = e.message; }
});

$("cancel-edit").addEventListener("click", resetForm);

$("entries").addEventListener("click", async (ev) => {
  const edit = ev.target.closest("[data-edit]");
  const del = ev.target.closest("[data-del]");
  if (edit) startEdit(edit.dataset.edit);
  if (del && confirm("Энэ бичлэгийг устгах уу?")) {
    try { await api(`/entries/${encodeURIComponent(del.dataset.del)}`, { method: "DELETE" }); toast("Устгалаа"); if (state.editingId === del.dataset.del) resetForm(); load(); }
    catch (e) { toast(e.message); }
  }
});

$("month").addEventListener("change", (ev) => { if (ev.target.value) setMonth(ev.target.value); });
$("prev-month").addEventListener("click", () => shiftMonth(-1));
$("next-month").addEventListener("click", () => shiftMonth(1));

// ================= Зээл =================
const loanState = { loans: [], editingId: null, payLoanId: null, open: new Set() };
const fmtRate = (r) => String(r).replace(".", ",");
const MN_MONTHS = ["1-р сар","2-р сар","3-р сар","4-р сар","5-р сар","6-р сар","7-р сар","8-р сар","9-р сар","10-р сар","11-р сар","12-р сар"];
const annuity = (P, ratePct, n) => {
  const r = ratePct / 100;
  if (!(P > 0) || !(n > 0)) return 0;
  return r === 0 ? Math.ceil(P / n) : Math.round((P * r) / (1 - Math.pow(1 + r, -n)));
};

document.querySelectorAll("input[data-money]").forEach((el) =>
  el.addEventListener("input", () => { const n = parseAmount(el.value); el.value = isNaN(n) ? "" : n.toLocaleString("en-US"); }));
document.querySelectorAll("dialog [data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

function switchTab(tab) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  $("tab-tx").classList.toggle("hidden", tab !== "tx");
  $("tab-loans").classList.toggle("hidden", tab !== "loans");
  localStorage.setItem("oz_tab", tab);
  if (tab === "loans") loadLoans(); else load();
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));

async function loadLoans() {
  try {
    const data = await api(`/loans?today=${today()}`);
    loanState.loans = data.loans;
    renderLoans(data.summary);
  } catch (e) { toast(e.message); }
}

function renderLoans(sum) {
  const m = Number(today().slice(5, 7));
  $("l-remaining").textContent = fmt(sum.totalRemaining);
  $("l-due-label").textContent = `${MN_MONTHS[m - 1]}д төлөх`;
  $("l-due").textContent = fmt(sum.dueThisMonth);
  const od = $("l-overdue");
  od.classList.toggle("hidden", !sum.overdueCount);
  od.textContent = sum.overdueCount ? `⚠ ${sum.overdueCount} зээлийн төлбөр хугацаа хэтэрсэн: ${fmt(sum.overdueAmount)}` : "";

  const box = $("loans");
  if (!loanState.loans.length) { box.innerHTML = `<div class="card"><p class="empty">Бүртгэлтэй зээл алга.</p></div>`; return; }
  const sorted = [...loanState.loans].sort((a, b) =>
    (a.calc.fullyPaid - b.calc.fullyPaid) || (b.calc.overdue - a.calc.overdue) || String(a.calc.nextDueDate).localeCompare(String(b.calc.nextDueDate)));
  box.innerHTML = sorted.map((l) => {
    const c = l.calc;
    const pct = c.scheduledTotal ? Math.min(100, Math.round((c.paidTotal / c.scheduledTotal) * 100)) : 0;
    const badge = c.fullyPaid ? `<span class="badge green">Төлөгдсөн</span>`
      : c.overdue ? `<span class="badge red">Хугацаа хэтэрсэн ${fmt(c.overdueAmount)}</span>`
      : `<span class="badge">Дараагийн: ${esc(c.nextDueDate)}</span>`;
    const pays = (l.payments || []).slice().reverse().map((p) => `
      <li><div><div>${esc(p.date)} · <b>${fmt(p.amount)}</b></div>
        <div class="meta">${p.principal !== null && p.principal !== undefined ? `үндсэн ${fmt(p.principal)} · хүү ${fmt(p.interest)}` : "нийт дүн"}${p.expenseId ? " · зарлагад орсон" : ""}${p.note ? " · " + esc(p.note) : ""}</div></div>
        <button class="btn small danger" data-pdel="${esc(l.id)}|${esc(p.id)}">Устгах</button></li>`).join("");
    return `<div class="card loan ${c.overdue ? "overdue" : ""}">
      <div class="head"><div><h3>${esc(l.lender)}</h3><div class="muted small">${fmt(l.principal)} · сарын ${fmtRate(l.monthlyRate)}% · ${l.termMonths} сар · сар бүрийн ${l.paymentDay}-нд</div></div>${badge}</div>
      <div class="kv">
        <div class="big"><span>Үлдэгдэл (хуваарь)</span><b>${fmt(c.remaining)}</b></div>
        <div><span>Төлсөн</span><b>${fmt(c.paidTotal)}</b></div>
        <div><span>Сарын төлбөр</span><b>${fmt(l.monthlyPayment)}</b></div>
        <div><span>Нийт төлөх (хуваарь)</span><b>${fmt(c.scheduledTotal)}</b></div>
        ${c.fullyPaid ? "" : `<div><span>Дараагийн төлөлт</span><b>${esc(c.nextDueDate)} · ${fmt(c.nextDueAmount)}</b></div>`}
        <div><span>Төлсөн сар</span><b>${c.coveredInstallments} / ${l.termMonths}</b></div>
        ${c.principalRemaining !== null ? `<div><span>Үндсэн зээлийн үлдэгдэл</span><b>${fmt(c.principalRemaining)}</b></div><div><span>Төлсөн хүү</span><b>${fmt(c.interestPaid)}</b></div>` : ""}
      </div>
      <div class="progress"><i data-w="${pct}"></i></div>
      ${l.note ? `<p class="muted small">${esc(l.note)}</p>` : ""}
      <div class="btns">
        ${c.fullyPaid ? "" : `<button class="btn primary small" data-pay="${esc(l.id)}">Төлбөр бүртгэх</button>`}
        <button class="btn small" data-hist="${esc(l.id)}">Түүх (${(l.payments || []).length})</button>
        <button class="btn small" data-ledit="${esc(l.id)}">Засах</button>
        <button class="btn small danger" data-ldel="${esc(l.id)}">Устгах</button>
      </div>
      <ul class="payments ${loanState.open.has(l.id) ? "" : "hidden"}" data-plist="${esc(l.id)}">${pays || `<li class="muted">Төлбөр бүртгээгүй</li>`}</ul>
    </div>`;
  }).join("");
  box.querySelectorAll(".progress i[data-w]").forEach((el) => { el.style.width = el.dataset.w + "%"; });
}

function updateSuggest() {
  const P = parseAmount($("ln-principal").value), r = Number($("ln-rate").value), n = Number($("ln-term").value);
  const el = $("ln-suggest");
  if (!(P > 0) || !(n > 0) || $("ln-rate").value === "" || r < 0) { el.classList.add("hidden"); return; }
  const a = annuity(P, r, n);
  el.innerHTML = `<span>Санал болгох (annuity): <b>${fmt(a)}</b>/сар</span><button type="button" class="btn small" id="use-suggest">Ашиглах</button>`;
  el.classList.remove("hidden");
  $("use-suggest").addEventListener("click", () => { $("ln-payment").value = a.toLocaleString("en-US"); });
}
["ln-principal", "ln-rate", "ln-term"].forEach((id) => $(id).addEventListener("input", updateSuggest));

function openLoanForm(loan) {
  loanState.editingId = loan ? loan.id : null;
  $("loan-form").reset();
  $("loan-title").textContent = loan ? "Зээл засах" : "Зээл нэмэх";
  $("loan-error").textContent = "";
  const t = today();
  $("ln-lender").value = loan?.lender || "";
  $("ln-principal").value = loan ? loan.principal.toLocaleString("en-US") : "";
  $("ln-rate").value = loan ? loan.monthlyRate : "";
  $("ln-start").value = loan?.startDate || t;
  $("ln-term").value = loan?.termMonths || "";
  $("ln-payment").value = loan ? loan.monthlyPayment.toLocaleString("en-US") : "";
  $("ln-day").value = loan?.paymentDay || Number(t.slice(8, 10));
  $("ln-note").value = loan?.note || "";
  updateSuggest();
  $("loan-dialog").showModal();
}
$("add-loan").addEventListener("click", () => openLoanForm(null));

$("loan-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("loan-error").textContent = "";
  const body = {
    lender: $("ln-lender").value.trim(),
    principal: parseAmount($("ln-principal").value),
    monthlyRate: Number($("ln-rate").value),
    startDate: $("ln-start").value,
    termMonths: Number($("ln-term").value),
    monthlyPayment: parseAmount($("ln-payment").value),
    paymentDay: Number($("ln-day").value),
    note: $("ln-note").value.trim(),
  };
  try {
    if (loanState.editingId) await api(`/loans/${loanState.editingId}`, { method: "PUT", body });
    else await api("/loans", { method: "POST", body });
    $("loan-dialog").close();
    toast(loanState.editingId ? "Хадгаллаа" : "Зээл нэмлээ");
    loadLoans();
  } catch (e) { $("loan-error").textContent = e.message; }
});

function openPayForm(loan) {
  loanState.payLoanId = loan.id;
  $("pay-form").reset();
  $("pay-error").textContent = "";
  $("pay-lender").textContent = `${loan.lender} · дараагийн төлөлт ${loan.calc.nextDueDate || "—"}`;
  $("pm-date").value = today();
  $("pm-amount").value = (loan.calc.nextDueAmount || loan.monthlyPayment).toLocaleString("en-US");
  $("pm-expense").checked = true;
  $("pm-split-wrap").classList.add("hidden");
  $("pay-dialog").showModal();
}
$("pm-split").addEventListener("change", () => {
  const on = $("pm-split").checked;
  $("pm-split-wrap").classList.toggle("hidden", !on);
  if (on && !$("pm-interest").value) {
    // Хүүгийн санал: үндсэн зээлийн үлдэгдэл × сарын хүү
    const l = loanState.loans.find((x) => x.id === loanState.payLoanId);
    const base = l.calc.principalRemaining ?? l.principal;
    const interest = Math.min(parseAmount($("pm-amount").value) || 0, Math.round(base * l.monthlyRate / 100));
    $("pm-interest").value = interest.toLocaleString("en-US");
    $("pm-principal").value = Math.max(0, (parseAmount($("pm-amount").value) || 0) - interest).toLocaleString("en-US");
  }
});
$("pm-interest").addEventListener("input", () => {
  const a = parseAmount($("pm-amount").value), i = parseAmount($("pm-interest").value);
  if (a > 0 && i >= 0 && i <= a) $("pm-principal").value = (a - i).toLocaleString("en-US");
});

$("pay-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("pay-error").textContent = "";
  const split = $("pm-split").checked;
  const body = {
    date: $("pm-date").value,
    amount: parseAmount($("pm-amount").value),
    principal: split ? parseAmount($("pm-principal").value) : null,
    interest: split ? parseAmount($("pm-interest").value) : null,
    note: $("pm-note").value.trim(),
    addExpense: $("pm-expense").checked,
  };
  if (split && (isNaN(body.principal) || isNaN(body.interest))) return ($("pay-error").textContent = "Үндсэн болон хүүгийн дүнг оруулна уу");
  try {
    await api(`/loans/${loanState.payLoanId}/payments`, { method: "POST", body });
    $("pay-dialog").close();
    toast(body.addExpense ? "Төлбөр бүртгэж, зарлагад нэмлээ" : "Төлбөр бүртгэлээ");
    loadLoans();
  } catch (e) { $("pay-error").textContent = e.message; }
});

$("loans").addEventListener("click", async (ev) => {
  const t = ev.target.closest("button");
  if (!t) return;
  const find = (id) => loanState.loans.find((l) => l.id === id);
  if (t.dataset.pay) openPayForm(find(t.dataset.pay));
  if (t.dataset.ledit) openLoanForm(find(t.dataset.ledit));
  if (t.dataset.hist) {
    const id = t.dataset.hist;
    loanState.open.has(id) ? loanState.open.delete(id) : loanState.open.add(id);
    document.querySelector(`[data-plist="${id}"]`).classList.toggle("hidden");
  }
  if (t.dataset.ldel && confirm("Энэ зээлийг устгах уу? Төлбөрийн түүх устна. Зарлагад орсон бичлэгүүд Гүйлгээ хэсэгт үлдэнэ.")) {
    try { await api(`/loans/${t.dataset.ldel}`, { method: "DELETE" }); toast("Зээл устгалаа"); loadLoans(); } catch (e) { toast(e.message); }
  }
  if (t.dataset.pdel) {
    const [lid, pid] = t.dataset.pdel.split("|");
    if (!confirm("Энэ төлбөрийг устгах уу? Холбогдсон зарлагын бичлэг мөн устна.")) return;
    try { await api(`/loans/${lid}/payments/${pid}`, { method: "DELETE" }); toast("Төлбөр устгалаа"); loadLoans(); } catch (e) { toast(e.message); }
  }
});

// --- Эхлэл ---
(async () => {
  state.month = localStorage.getItem("oz_month") || today().slice(0, 7);
  try {
    await api("/me"); showApp(); setMonth(state.month);
    if (localStorage.getItem("oz_tab") === "loans") switchTab("loans");
  } catch { showLogin(); }
})();
