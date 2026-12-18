// Regras de cálculo, sem acesso a tela ou banco de dados.
import { PLAN, REV_KM, REV_MONTHS, TOLERANCE_KM, TOLERANCE_DAYS } from './plan.js';

const pad = (n) => String(n).padStart(2, '0');
const toUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUTC = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

export const todayISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const diffDays = (from, to) => Math.round((toUTC(to) - toUTC(from)) / 864e5);
export const addDays = (s, n) => fromUTC(toUTC(s) + n * 864e5);

export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, lastDay))}`;
}

export const fmtDate = (s) => (s ? s.split('-').reverse().join('/') : '—');
export const fmtKm = (n) => (n == null ? '—' : `${Math.round(n).toLocaleString('pt-BR')} km`);
export const fmtBRL = (n) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const fmtNum = (n, d = 1) => (n == null ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));

/** Aceita "1.234,56", "1234,56" e "1234.56". */
export function parseNum(v) {
  let s = String(v ?? '').trim().replace(/\s|R\$/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Quilometragem é sempre inteira: "13.000" significa treze mil. */
export function parseKm(v) {
  const s = String(v ?? '').replace(/\D/g, '');
  return s ? Number(s) : null;
}

export function kmPoints(D) {
  const pts = [];
  const s = D.settings;
  if (s) {
    pts.push({ date: s.lastRev.date, km: s.lastRev.km, source: 'lastRev' });
    pts.push({ date: s.setupDate, km: s.setupKm, source: 'setup' });
  }
  for (const [source, list] of [['odometer', D.odometer], ['services', D.services], ['fuels', D.fuels]]) {
    for (const r of list) if (r.km != null && r.date) pts.push({ date: r.date, km: r.km, source, id: r.id });
  }
  return pts.sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
}

/**
 * Confere uma km nova contra as leituras vizinhas, ignorando o próprio registro.
 * Devolve null se estiver coerente, ou { kind: 'low' | 'high', ref } para avisar.
 */
export function kmCheck(D, km, date, excludeId = null) {
  const pts = kmPoints(D).filter((p) => !excludeId || p.id !== excludeId);
  const before = pts.filter((p) => p.date <= date);
  const prior = before.reduce((m, p) => (!m || p.km > m.km ? p : m), null);
  if (prior && km < prior.km) return { kind: 'low', ref: prior };
  if (prior) {
    // Mais de 2.000 km acima da leitura anterior, além de 800 km por dia, é quase certamente erro de digitação.
    const limit = prior.km + 2000 + 800 * Math.max(0, diffDays(prior.date, date));
    if (km > limit) return { kind: 'high', ref: prior };
  }
  const later = pts.filter((p) => p.date > date && p.km < km);
  if (later.length) return { kind: 'laterLow', ref: later[0] };
  return null;
}

/** Km estimada numa data, interpolando entre as leituras vizinhas. */
export function kmAt(pts, date) {
  let prev = null;
  let next = null;
  for (const p of pts) {
    if (p.date <= date) { if (!prev || p.km >= prev.km || p.date > prev.date) prev = p; } else { next = p; break; }
  }
  if (!prev) return null;
  if (!next) return prev.km;
  const span = diffDays(prev.date, next.date);
  return span > 0 ? prev.km + ((next.km - prev.km) * diffDays(prev.date, date)) / span : prev.km;
}

export const currentKm = (D) => kmPoints(D).reduce((m, p) => Math.max(m, p.km), 0);

export function lastKmReading(D) {
  const pts = kmPoints(D);
  return pts.length ? pts[pts.length - 1] : null;
}

/** Média diária entre a primeira e a última leitura; exige ao menos 14 dias. */
export function kmPerDay(D) {
  const pts = kmPoints(D);
  if (pts.length < 2) return null;
  const span = diffDays(pts[0].date, pts[pts.length - 1].date);
  if (span < 14) return null;
  const dist = pts[pts.length - 1].km - pts[0].km;
  return dist > 0 ? dist / span : null;
}

export function lastRevision(D) {
  let best = D.settings.lastRev;
  for (const r of D.services) if (r.revision && r.revision > best.n) best = { n: r.revision, date: r.date, km: r.km };
  return best;
}

export function nextRevision(D) {
  const r = lastRevision(D);
  const n = r.n + 1;
  return {
    n, dueKm: r.km + REV_KM, dueDate: addMonths(r.date, REV_MONTHS),
    items: PLAN.filter((i) => i.every && n % i.every === 0),
  };
}

export const allItems = (D) => [...PLAN, ...D.custom.map((c) => ({ ...c, kind: 'Lembrete', base: 'custom', isCustom: true }))];

export function intervalOf(item, settings) {
  let km = item.every ? item.every * REV_KM : item.km ?? null;
  let months = item.every ? item.every * REV_MONTHS : item.months ?? null;
  if (item.severe && settings.severeOil) {
    km = km == null ? null : km / 2;
    months = months == null ? null : months / 2;
  }
  return { km, months };
}

export function lastDone(item, D) {
  let found = null;
  for (const s of D.services) {
    if (!s.items?.includes(item.id)) continue;
    if (!found || s.date > found.date || (s.date === found.date && s.km > found.km)) found = s;
  }
  return found;
}

/** Calcula o próximo vencimento do item. */
export function dueOf(item, D) {
  const { km, months } = intervalOf(item, D.settings);
  const done = lastDone(item, D);
  const after = (baseKm, baseDate, steps = 1) => ({
    dueKm: km == null ? null : baseKm + km * steps,
    dueDate: months == null ? null : addMonths(baseDate, months * steps),
  });

  if (done) return { ...after(done.km, done.date), done };
  if (item.every) {
    // Sem registro próprio: continua o ciclo a partir da última revisão informada no cadastro.
    const rev = D.settings.lastRev;
    const remainder = rev.n % item.every;
    const fractionLeft = remainder === 0 ? 1 : (item.every - remainder) / item.every;
    return after(rev.km, rev.date, fractionLeft);
  }
  if (item.base === 'unknown') return { unknown: true, dueKm: null, dueDate: null };
  if (item.base === 'start') return after(0, D.settings.startDate);
  if (item.base === 'custom') return after(item.baseKm ?? 0, item.baseDate);
  return after(D.settings.setupKm, D.settings.setupDate); // base 'setup'
}

const soonKm = (km) => Math.max(100, Math.min(1000, km * 0.1));

/** Situação de um item: overdue, unknown, soon ou ok. */
export function evaluate(item, D, today = todayISO()) {
  const due = dueOf(item, D);
  const { km, months } = intervalOf(item, D.settings);
  const base = { item, ...due, interval: { km, months } };
  if (due.unknown) return { ...base, level: 'unknown', text: 'Sem registro da última troca' };

  const odo = currentKm(D);
  const remKm = due.dueKm == null ? null : due.dueKm - odo;
  const remDays = due.dueDate == null ? null : diffDays(today, due.dueDate);
  const overdue = (remKm != null && remKm < 0) || (remDays != null && remDays < 0);
  const soon = (remKm != null && remKm <= soonKm(km)) || (remDays != null && remDays <= TOLERANCE_DAYS);
  const withinTolerance = overdue && !!item.every
    && (remDays == null || remDays >= -TOLERANCE_DAYS)
    && (remKm == null || remKm >= -TOLERANCE_KM);
  const level = withinTolerance ? 'grace' : overdue ? 'overdue' : soon ? 'soon' : 'ok';

  let text;
  if (overdue) {
    const parts = [];
    if (remDays != null && remDays < 0) parts.push(`venceu em ${fmtDate(due.dueDate)}`);
    if (remKm != null && remKm < 0) parts.push(`passou ${fmtKm(-remKm)}`);
    text = parts.join(' · ');
    text = text[0].toUpperCase() + text.slice(1);
    if (withinTolerance) {
      const lim = [];
      if (due.dueDate) lim.push(fmtDate(addDays(due.dueDate, TOLERANCE_DAYS)));
      if (due.dueKm != null) lim.push(fmtKm(due.dueKm + TOLERANCE_KM));
      text += ` · tolerância até ${lim.join(' ou ')}`;
    }
  } else {
    const parts = [];
    if (due.dueDate) parts.push(fmtDate(due.dueDate));
    if (due.dueKm != null) parts.push(fmtKm(due.dueKm));
    text = `Até ${parts.join(' ou ')}`;
  }
  return { ...base, level, remKm, remDays, withinTolerance, text };
}

const RANK = { overdue: 0, grace: 1, unknown: 2, soon: 3, ok: 4 };

export function evaluateAll(D, today = todayISO()) {
  const weight = (e) => (e.remDays != null ? e.remDays : 1e6) + (e.remKm != null ? e.remKm / 1000 : 0);
  return allItems(D).map((i) => evaluate(i, D, today))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || weight(a) - weight(b));
}

/** Data estimada em que o carro atinge a quilometragem pedida, no ritmo atual. */
export function predictDateForKm(targetKm, D, today = todayISO()) {
  const rate = kmPerDay(D);
  const odo = currentKm(D);
  if (!rate || targetKm == null || targetKm <= odo) return null;
  return addDays(today, Math.round((targetKm - odo) / rate));
}

/** Avisos do popup de abertura. */
export function openingAlerts(D, today = todayISO()) {
  const items = evaluateAll(D, today).filter((e) => e.level !== 'ok');
  const bills = billAlerts(D, today);
  const notes = [];
  const reading = lastKmReading(D);
  if (reading) {
    const age = diffDays(reading.date, today);
    if (age > 30) notes.push({ key: 'km', text: `Sua quilometragem não é atualizada há ${age} dias.` });
  }
  const recallAge = D.settings.lastRecallCheck ? diffDays(D.settings.lastRecallCheck, today) : null;
  if (D.settings.vin && (recallAge == null || recallAge > 180)) {
    notes.push({ key: 'recall', text: recallAge == null ? 'Consulte se há recall para o seu chassi (Ajustes › Recall).' : `Sua última consulta de recall foi há ${recallAge} dias. Vale conferir de novo em Ajustes › Recall.` });
  }
  const hasRecords = D.services.length + D.fuels.length + D.expenses.length > 0;
  const lastBackup = D.settings.lastBackup;
  if (hasRecords && (!lastBackup || diffDays(lastBackup, today) > 30)) {
    notes.push({ key: 'backup', text: lastBackup ? 'Seu último backup tem mais de 30 dias.' : 'Você ainda não fez nenhum backup dos dados.' });
  }
  return { items, bills, notes };
}

/**
 * Consumo entre tanques cheios. O trecho depois de um tanque cheio queima o
 * combustível colocado nele; os litros do abastecimento seguinte medem o gasto.
 */
export function fuelSegments(fuels) {
  const sorted = [...fuels].sort((a, b) => a.km - b.km || a.date.localeCompare(b.date));
  const out = [];
  let startIdx = -1;
  sorted.forEach((f, i) => {
    if (!f.full) return;
    if (startIdx >= 0) {
      const start = sorted[startIdx];
      const range = sorted.slice(startIdx + 1, i + 1);
      const liters = range.reduce((s, r) => s + r.liters, 0);
      const dist = f.km - start.km;
      if (dist > 0 && liters > 0) {
        const burned = [start, ...range.slice(0, -1)];
        const types = new Set(burned.map((r) => r.fuel));
        const fuel = types.size === 1 ? start.fuel : 'mistura';
        const price = start.total / start.liters;
        out.push({ endId: f.id, endDate: f.date, fuel, dist, liters, kml: dist / liters, costKm: (liters * price) / dist });
      }
    }
    startIdx = i;
  });
  return out;
}

export function fuelAverages(fuels) {
  const result = {};
  for (const s of fuelSegments(fuels)) {
    if (s.fuel === 'mistura') continue;
    const a = (result[s.fuel] ||= { dist: 0, liters: 0, cost: 0, tanks: 0 });
    a.dist += s.dist; a.liters += s.liters; a.cost += s.costKm * s.dist; a.tanks += 1;
  }
  for (const a of Object.values(result)) { a.kml = a.dist / a.liters; a.costKm = a.cost / a.dist; }
  return result;
}

export const isPlanned = (e) => e.status === 'planned';

export function yearSummary(D, year) {
  const inYear = (r) => r.date.startsWith(String(year));
  const sum = (list) => list.reduce((s, r) => s + (r.total ?? r.cost ?? r.value ?? 0), 0);
  const maintenance = sum(D.services.filter(inYear));
  const fuel = sum(D.fuels.filter(inYear));
  const expenses = D.expenses.filter(inYear);
  const paid = expenses.filter((e) => !isPlanned(e));
  const plannedList = expenses.filter(isPlanned);
  const other = sum(paid);
  const planned = sum(plannedList);
  const byCat = {};
  for (const e of paid) byCat[e.category] = (byCat[e.category] || 0) + e.value;

  // Km do ano: da km estimada em 1º de janeiro até a última leitura do ano (ou 31/12).
  const pts = kmPoints(D);
  const inside = pts.filter(inYear);
  let km = 0;
  if (inside.length || pts.some((p) => p.date < `${year}-01-01`)) {
    const start = kmAt(pts, `${year}-01-01`) ?? (inside.length ? Math.min(...inside.map((p) => p.km)) : null);
    const end = kmAt(pts, `${year}-12-31`);
    if (start != null && end != null) km = Math.max(0, Math.round(end - start));
  }
  const total = maintenance + fuel + other;
  return { maintenance, fuel, other, total, planned, projected: total + planned, byCat, km, costKm: km > 0 ? total / km : null };
}

export function yearsWithData(D, today = todayISO()) {
  const set = new Set([Number(today.slice(0, 4))]);
  for (const list of [D.services, D.fuels, D.expenses]) for (const r of list) set.add(Number(r.date.slice(0, 4)));
  return [...set].sort((a, b) => b - a);
}

/* ---------- IPVA, licenciamento e seguro ---------- */

/** Ano de referência: parcelas contam no ano da 1ª parcela, mesmo que algumas caiam no ano seguinte. */
export const refYearOf = (e) => e.refYear ?? Number(e.date.slice(0, 4));

/** Divide um total em n parcelas em centavos; a diferença de arredondamento vai na 1ª. */
export function splitInstallments(total, n) {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (base + (i === 0 ? cents - base * n : 0)) / 100);
}

/** Tira o "parcela x/y" de uma observação. */
export const stripInstallment = (note) => (note ?? '').replace(/\s*·?\s*parcela \d+\/\d+\s*$/i, '').trim();

/** Soma por categoria e ano, separando o que foi pago do que está previsto. */
export function fixedCostsTable(D, cats, years) {
  const rows = cats.map((cat) => ({
    cat,
    cells: years.map((y) => {
      const list = D.expenses.filter((e) => e.category === cat && refYearOf(e) === y);
      const paid = list.filter((e) => !isPlanned(e)).reduce((s, e) => s + e.value, 0);
      const planned = list.filter(isPlanned).reduce((s, e) => s + e.value, 0);
      return { year: y, paid, planned, total: paid + planned, count: list.length, last: list.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null };
    }),
  }));
  const totals = years.map((y, i) => rows.reduce((s, r) => s + r.cells[i].total, 0));
  return { rows, totals };
}

/** Contas previstas vencidas ou vencendo em até 30 dias. */
export function billAlerts(D, today = todayISO()) {
  return D.expenses.filter(isPlanned)
    .map((e) => ({ e, days: diffDays(today, e.date) }))
    .filter((b) => b.days <= TOLERANCE_DAYS)
    .sort((a, b) => a.days - b.days)
    .map(({ e, days }) => ({
      expense: e,
      level: days < 0 ? 'overdue' : 'soon',
      text: `${days < 0 ? 'Venceu' : days === 0 ? 'Vence hoje,' : 'Vence'} em ${fmtDate(e.date)} · ${fmtBRL(e.value)}`,
    }));
}

/**
 * Custo anual estimado: valores fixos mais recentes (pagos ou previstos) e
 * gastos variáveis no ritmo dos últimos 12 meses.
 */
export function annualEstimate(D, fixedCats, today = todayISO()) {
  const fixed = fixedCats.map((cat) => {
    const list = D.expenses.filter((e) => e.category === cat);
    if (!list.length) return { cat, value: null, year: null };
    const year = Math.max(...list.map(refYearOf));
    const value = list.filter((e) => refYearOf(e) === year).reduce((s, e) => s + e.value, 0);
    return { cat, value, year };
  });
  const since = addDays(today, -365);
  const recent = (r) => r.date > since && r.date <= today;
  const rate = kmPerDay(D);
  const annualKm = rate ? rate * 365 : null;
  const segs = fuelSegments(D.fuels).filter((s) => s.endDate > since);
  const segDist = segs.reduce((s, x) => s + x.dist, 0);
  const fuelCostKm = segDist ? segs.reduce((s, x) => s + x.costKm * x.dist, 0) / segDist : null;
  const fuel = fuelCostKm != null && annualKm ? fuelCostKm * annualKm : null;
  const maintenance = D.services.filter(recent).reduce((s, r) => s + (r.cost || 0), 0);
  const other = D.expenses.filter((e) => !isPlanned(e) && !fixedCats.includes(e.category) && recent(e))
    .reduce((s, e) => s + e.value, 0);
  const dep = fipeDepreciation(D.settings.fipe);
  const depreciation = dep?.annual ?? null;
  const total = fixed.reduce((s, f) => s + (f.value ?? 0), 0) + (fuel ?? 0) + maintenance + other + (depreciation ?? 0);
  return { fixed, fuel, fuelCostKm, annualKm, maintenance, other, depreciation, dep, total };
}

/* ---------- Etanol ou gasolina ---------- */

/** Média ponderada pela distância dos últimos n tanques medidos de cada combustível. */
export function recentKml(fuels, n = 6) {
  const out = {};
  for (const type of ['gasolina', 'etanol']) {
    const segs = fuelSegments(fuels).filter((s) => s.fuel === type).slice(-n);
    if (!segs.length) continue;
    const dist = segs.reduce((s, x) => s + x.dist, 0);
    const liters = segs.reduce((s, x) => s + x.liters, 0);
    out[type] = { kml: dist / liters, tanks: segs.length };
  }
  return out;
}

/**
 * Relação de rendimento etanol/gasolina. Usa as suas medições quando há tanques
 * dos dois combustíveis; senão, a referência do Inmetro na cidade.
 */
export function fuelRatio(fuels, reference) {
  const m = recentKml(fuels);
  if (m.etanol && m.gasolina) {
    return { source: 'medido', etanol: m.etanol.kml, gasolina: m.gasolina.kml, ratio: m.etanol.kml / m.gasolina.kml, tanks: m };
  }
  return {
    source: 'referencia', missing: !m.etanol && !m.gasolina ? 'ambos' : m.etanol ? 'gasolina' : 'etanol',
    etanol: reference.etanol.cidade, gasolina: reference.gasolina.cidade,
    ratio: reference.etanol.cidade / reference.gasolina.cidade, tanks: m,
  };
}

export function compareFuels(priceE, priceG, r) {
  if (!priceE || !priceG) return null;
  const costE = priceE / r.etanol;
  const costG = priceG / r.gasolina;
  return {
    priceRatio: priceE / priceG,
    costE, costG,
    best: costE < costG ? 'etanol' : costE > costG ? 'gasolina' : 'empate',
    savePer100: Math.abs(costE - costG) * 100,
    breakEvenE: priceG * r.ratio,
  };
}

/** Último preço por litro pago de cada combustível. */
export function lastPrices(fuels) {
  const out = {};
  for (const f of [...fuels].sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km)) out[f.fuel] = f.total / f.liters;
  return out;
}

/* ---------- Lavagens ---------- */

export const looksLikeWash = (s) => !s.revision && !(s.items?.length) && /lava(gem|-?jato|\b)|lavei|ducha|higieniza/i.test(`${s.title ?? ''} ${s.notes ?? ''}`);

export function washSummary(D, year, cat = 'Lavagem') {
  const all = D.expenses.filter((e) => e.category === cat && !isPlanned(e)).sort((a, b) => b.date.localeCompare(a.date));
  const inYear = all.filter((e) => e.date.startsWith(String(year)));
  const total = inYear.reduce((s, e) => s + e.value, 0);
  return { count: inYear.length, total, avg: inYear.length ? total / inYear.length : null, last: all[0] ?? null };
}

/* ---------- Gastos por mês ---------- */

export function monthlyCosts(D, year) {
  const months = Array.from({ length: 12 }, () => ({ fuel: 0, maintenance: 0, other: 0 }));
  const at = (r) => (r.date.startsWith(String(year)) ? months[Number(r.date.slice(5, 7)) - 1] : null);
  for (const f of D.fuels) { const m = at(f); if (m) m.fuel += f.total; }
  for (const s of D.services) { const m = at(s); if (m) m.maintenance += s.cost || 0; }
  for (const e of D.expenses) { const m = at(e); if (m && !isPlanned(e)) m.other += e.value; }
  return months;
}

/* ---------- Fipe ---------- */

export const fipeCurrent = (f) => (f?.history?.length ? f.history[f.history.length - 1] : null);

/**
 * Perda de valor estimada em 12 meses. Com um ano de histórico guardado, usa a
 * queda real; antes disso, a diferença para o mesmo modelo um ano mais velho
 * (quanto o carro perde por envelhecer um ano, nos preços de hoje).
 */
export function fipeDepreciation(f) {
  const cur = fipeCurrent(f);
  if (!cur) return null;
  const old = f.history.find((h) => cur.ref - h.ref >= 12 && cur.ref - h.ref <= 14);
  if (old) return { annual: old.value - cur.value, method: 'historico', from: old };
  if (f.olderYear?.value) return { annual: cur.value - f.olderYear.value, method: 'idade', olderYear: f.olderYear };
  return null;
}

/** Variação em relação ao mês anterior guardado. */
export function fipeMonthChange(f) {
  const h = f?.history ?? [];
  if (h.length < 2) return null;
  const a = h[h.length - 2];
  const b = h[h.length - 1];
  return b.ref - a.ref === 1 ? { diff: b.value - a.value, pct: (b.value - a.value) / a.value } : null;
}
