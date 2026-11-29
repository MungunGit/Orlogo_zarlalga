// Зээлийн тооцооны цэвэр функцууд (storage-гүй, тест хийхэд хялбар)
//
// Үлдэгдлийн арга (UI дээр тайлбартай):
//   Хуваарийн нийт дүн  = сарын төлбөр × хугацаа (сар)
//   Үлдэгдэл            = max(0, хуваарийн нийт дүн − нийт төлсөн)
// Энэ нь гэрээний хуваарийн дагуух үлдэгдэл. Хугацаанаас өмнө хаах дүн ББСБ-ийн
// тооцооноос (хүүг өдрөөр бодох гэх мэт) зөрж болно.
// Бүх төлбөрийг үндсэн/хүү гэж хуваан оруулсан бол "Үндсэн зээлийн үлдэгдэл" = зээлийн
// дүн − төлсөн үндсэн төлбөр гэж нэмж харуулна.

export const LOAN_EXPENSE_CATEGORY = "Зээлийн төлбөр";
const MAX_AMOUNT = 1e13;
export const APP_MAX = 60;

/** Зээлийн бүлэг (апп): app талбар байвал түүнийг, эс бөгөөс ББСБ-ийн нэрийн " – " / " (" -ээс өмнөх хэсгийг */
export function loanGroupName(loan) {
  const app = String(loan?.app || "").trim();
  if (app) return app;
  const lender = String(loan?.lender || "").trim();
  const cut = lender.split(/\s+[–—-]\s+|\s*\(/)[0].trim();
  return cut || lender || "Бусад";
}

export function isValidDate(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return false;
  const t = new Date(d + "T00:00:00Z");
  return !isNaN(t) && t.toISOString().slice(0, 10) === d;
}

const isPosInt = (n) => Number.isInteger(n) && n > 0 && n <= MAX_AMOUNT;
const isNonNegInt = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_AMOUNT;

export function validateLoan(body) {
  const errors = [];
  const lender = String(body?.lender || "").trim().slice(0, 80);
  const principal = Number(body?.principal);
  const monthlyRate = Math.round(Number(body?.monthlyRate) * 100) / 100;
  const startDate = String(body?.startDate || "");
  const termMonths = Number(body?.termMonths);
  const monthlyPayment = Number(body?.monthlyPayment);
  const paymentDay = Number(body?.paymentDay);
  const note = String(body?.note || "").trim().slice(0, 500);
  // Апп / байгууллага (заавал биш): зээлүүдийг бүлэглэхэд ашиглана
  const rawApp = body?.app;
  const app = typeof rawApp === "string" ? rawApp.trim().replace(/\s+/g, " ").slice(0, APP_MAX) : "";
  if (rawApp !== undefined && rawApp !== null && typeof rawApp !== "string") errors.push("Апп / байгууллагын нэр буруу");
  // Төлөлт бүрийн дүн (заавал биш): хугацааны сар бүрт нэг бүхэл тоо
  let schedule = null;
  const rawS = body?.schedule;
  if (rawS !== undefined && rawS !== null && !(Array.isArray(rawS) && rawS.length === 0)) {
    if (!Array.isArray(rawS)) errors.push("Төлөлтийн хуваарь буруу");
    else {
      schedule = rawS.map(Number);
      if (!schedule.every(isPosInt)) errors.push("Төлөлт бүрийн дүн эерэг бүхэл тоо байх ёстой");
      else if (schedule.length !== termMonths) errors.push(`Төлөлтийн хуваарь ${Number.isInteger(termMonths) ? termMonths : "?"} дүнтэй байх ёстой`);
    }
  }
  if (!lender) errors.push("ББСБ-ийн нэр оруулна уу");
  if (!isPosInt(principal)) errors.push("Зээлийн дүн эерэг бүхэл тоо байх ёстой");
  if (!Number.isFinite(monthlyRate) || monthlyRate < 0 || monthlyRate > 100) errors.push("Сарын хүү 0–100% хооронд байх ёстой");
  if (!isValidDate(startDate)) errors.push("Эхэлсэн огноо буруу");
  if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 600) errors.push("Хугацаа 1–600 сар байх ёстой");
  if (!isPosInt(monthlyPayment)) errors.push("Сарын төлбөр эерэг бүхэл тоо байх ёстой");
  if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) errors.push("Төлөх өдөр 1–31 байх ёстой");
  return { errors, loan: { app, lender, principal, monthlyRate, startDate, termMonths, monthlyPayment, paymentDay, note, schedule } };
}

export function validatePayment(body) {
  const errors = [];
  const date = String(body?.date || "");
  const amount = Number(body?.amount);
  const has = (v) => v !== undefined && v !== null && v !== "";
  let principal = has(body?.principal) ? Number(body.principal) : null;
  let interest = has(body?.interest) ? Number(body.interest) : null;
  const note = String(body?.note || "").trim().slice(0, 200);
  if (!isValidDate(date)) errors.push("Огноо буруу");
  if (!isPosInt(amount)) errors.push("Төлсөн дүн эерэг бүхэл тоо байх ёстой");
  if (principal !== null && !isNonNegInt(principal)) errors.push("Үндсэн төлбөр буруу");
  if (interest !== null && !isNonNegInt(interest)) errors.push("Хүүгийн төлбөр буруу");
  if (!errors.length) {
    if (principal !== null && interest === null) interest = amount - principal;
    if (interest !== null && principal === null) principal = amount - interest;
    if (principal !== null && (principal < 0 || interest < 0 || principal + interest !== amount))
      errors.push("Үндсэн + хүү нь нийт дүнтэй тэнцүү байх ёстой");
  }
  return { errors, payment: { date, amount, principal, interest, note } };
}

/** Annuity (тэнцүү төлбөр) санал болгох сарын төлбөр. rate = сарын хүү % */
export function annuityPayment(principal, monthlyRatePct, termMonths) {
  const r = monthlyRatePct / 100;
  if (!(principal > 0) || !(termMonths > 0)) return 0;
  if (r === 0) return Math.ceil(principal / termMonths);
  return Math.round((principal * r) / (1 - Math.pow(1 + r, -termMonths)));
}

const pad = (n) => String(n).padStart(2, "0");
/** k-р төлөлтийн огноо (эхэлсэн сараас k сарын дараа, төлөх өдөр; сарын сүүлээр хязгаарлана) */
export function dueDate(startDate, paymentDay, k) {
  const [y, m] = startDate.split("-").map(Number);
  const idx = (m - 1) + k;
  const yy = y + Math.floor(idx / 12);
  const mm = (idx % 12) + 1;
  const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${pad(mm)}-${pad(Math.min(paymentDay, dim))}`;
}

const endOfMonth = (d) => {
  const [y, m] = d.split("-").map(Number);
  return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
};

/** Нэг зээлийн тооцоо. today = "YYYY-MM-DD" (хэрэглэгчийн орон нутгийн огноо) */
export function computeLoan(loan, today) {
  const payments = loan.payments || [];
  const mp = loan.monthlyPayment;
  const n = loan.termMonths;
  // Төлөлт бүрийн дүн: хуваарь байвал түүнийг, эс бөгөөс тэнцүү (сарын төлбөр)
  const amounts = Array.isArray(loan.schedule) && loan.schedule.length === n ? loan.schedule : Array(n).fill(mp);
  const cum = [0]; for (let k = 0; k < n; k++) cum.push(cum[k] + amounts[k]);
  const scheduledTotal = cum[n];
  const paidTotal = payments.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, scheduledTotal - paidTotal);
  const split = payments.filter((p) => p.principal !== null && p.principal !== undefined);
  // Үндсэн зээлийн үлдэгдлийг зөвхөн бүх төлбөр хуваагдсан үед харуулна (эс бөгөөс буруу дүр зураг өгнө)
  const allSplit = payments.length > 0 && split.length === payments.length;
  const principalPaid = split.reduce((s, p) => s + p.principal, 0);
  const interestPaid = split.reduce((s, p) => s + p.interest, 0);

  // Төлөлтүүдийн тоо (төлсөн дүнгээр хамрагдсан)
  const countDueBy = (date) => { let c = 0; for (let k = 1; k <= n; k++) if (dueDate(loan.startDate, loan.paymentDay, k) <= date) c = k; else break; return c; };
  const owedBy = (count) => Math.max(0, cum[Math.min(count, n)] - paidTotal);

  const fullyPaid = remaining === 0;
  const dueBeforeToday = countDueBy(prevDay(today));
  const overdueAmount = fullyPaid ? 0 : owedBy(dueBeforeToday);
  const dueThisMonth = fullyPaid ? 0 : owedBy(countDueBy(endOfMonth(today))); // хэтэрсэн дүн орсон
  let coveredInstallments = 0; while (coveredInstallments < n && cum[coveredInstallments + 1] <= paidTotal) coveredInstallments++;
  const nextIndex = fullyPaid ? null : coveredInstallments + 1;
  const nextDueDate = nextIndex ? dueDate(loan.startDate, loan.paymentDay, nextIndex) : null;
  const nextDueAmount = nextIndex ? Math.min(amounts[nextIndex - 1], remaining, cum[nextIndex] - paidTotal) : 0;
  // Төлөлт бүрийн жагсаалт (огноо, дүн, хэдэн төгрөг нь төлөгдсөн)
  const installments = amounts.map((amount, i) => ({
    index: i + 1, date: dueDate(loan.startDate, loan.paymentDay, i + 1), amount,
    paid: Math.max(0, Math.min(amount, paidTotal - cum[i])),
  }));

  return {
    scheduledTotal, paidTotal, remaining,
    principalPaid: allSplit ? principalPaid : null,
    interestPaid: allSplit ? interestPaid : null,
    principalRemaining: allSplit ? Math.max(0, loan.principal - principalPaid) : null,
    customSchedule: Array.isArray(loan.schedule) && loan.schedule.length === n,
    installments,
    coveredInstallments, nextIndex, nextDueDate, nextDueAmount,
    overdue: overdueAmount > 0, overdueAmount, dueThisMonth, fullyPaid,
    endDate: dueDate(loan.startDate, loan.paymentDay, n),
    suggestedPayment: annuityPayment(loan.principal, loan.monthlyRate, n),
  };
}

function prevDay(d) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

export function summarizeLoans(computed) {
  return computed.reduce((s, l) => ({
    totalRemaining: s.totalRemaining + l.calc.remaining,
    dueThisMonth: s.dueThisMonth + l.calc.dueThisMonth,
    overdueCount: s.overdueCount + (l.calc.overdue ? 1 : 0),
    overdueAmount: s.overdueAmount + l.calc.overdueAmount,
    activeCount: s.activeCount + (l.calc.fullyPaid ? 0 : 1),
  }), { totalRemaining: 0, dueThisMonth: 0, overdueCount: 0, overdueAmount: 0, activeCount: 0 });
}
