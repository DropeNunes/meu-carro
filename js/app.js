import { PLAN, SPECS, FUELS, EXPENSE_CATS, FUEL_REFERENCE, FIXED_CATS, WASH_CAT } from './plan.js';
import * as L from './logic.js';
import * as db from './db.js';
import * as fipe from './fipe.js';
import { lineChart, stackedBars, bindCharts } from './charts.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fuelName = (f) => (f === 'gasolina' ? 'Gasolina' : f === 'etanol' ? 'Etanol' : 'Mistura');
const icon = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  home: icon('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>'),
  plan: icon('<path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>'),
  history: icon('<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17a2 2 0 0 0 3 3l5.500-5.500a4 4 0 0 0 5-5l-2.500 2.500-2.500-1-1-2.500z"/>'),
  fuel: icon('<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16"/><path d="M3 21h14M8 8h4"/><path d="M15 12h2a2 2 0 0 1 2 2v3a1.500 1.500 0 0 0 3 0V9l-3-3"/>'),
  money: icon('<circle cx="12" cy="12" r="9"/><path d="M15 9.500c-.5-1.200-1.600-1.800-3-1.800-1.700 0-3 .9-3 2.200 0 3 6 1.500 6 4.300 0 1.300-1.300 2.200-3 2.200-1.500 0-2.700-.7-3.100-1.900M12 6v12"/>'),
  gear: icon('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.200l2-1.500-2-3.400-2.300.9a7 7 0 0 0-2-1.200L14 3h-4l-.6 2.600a7 7 0 0 0-2 1.200l-2.300-.9-2 3.400 2 1.500a7 7 0 0 0 0 2.400l-2 1.500 2 3.400 2.300-.9a7 7 0 0 0 2 1.200L10 21h4l.6-2.600a7 7 0 0 0 2-1.200l2.300.9 2-3.400-2-1.500c.1-.4.1-.8.1-1.200z"/>'),
  close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
};
// Cabeçalho com título grande, no estilo dos apps da Apple.
const head = (title, { eyebrow = '', lead = '', action = '' } = {}) => `
  <header class="lt"><div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h1>${title}</h1></div>${action}</header>
  ${lead ? `<p class="lead">${lead}</p>` : ''}`;
const addBtn = (act, label) => `<button class="tb" data-act="${act}" aria-label="${label}">${ICONS.plus}</button>`;
const TABS = [['home', 'Início'], ['plan', 'Plano'], ['history', 'Serviços'], ['fuel', 'Consumo'], ['money', 'Custos']];
const LEVEL = { overdue: 'Vencido', grace: 'Na tolerância', unknown: 'Verificar', soon: 'Próximo', ok: 'Em dia' };
const badge = (level) => `<span class="badge ${level}">${LEVEL[level]}</span>`;

let D = null;
let route = 'home';
let moneyYear = Number(L.todayISO().slice(0, 4));
let lastPopup = 0;
const calc = { etanol: null, gasolina: null };

async function refresh() {
  D = await db.loadAll();
  render();
}

function render() {
  const view = $('#view');
  const tabs = $('#tabs');
  if (!D.settings) {
    tabs.hidden = true;
    view.innerHTML = setupView();
    return;
  }
  tabs.hidden = false;
  tabs.innerHTML = TABS.map(([id, label]) => `<button data-act="nav" data-to="${id}" ${route === id ? 'aria-current="page"' : ''}>${ICONS[id]}<span>${label}</span></button>`).join('');
  view.innerHTML = VIEWS[route]();
}

/* ---------- Telas ---------- */

function setupView() {
  return `
  ${head('Meu Carro', { lead: 'Vamos cadastrar a situação atual do carro.' })}
  <form id="setup-form">
    <div id="form-err" class="err" hidden></div>
    <label class="f">Veículo<input name="name" value="Jeep Compass Limited T270 1.3 TB 4x2 2023" required></label>
    <label class="f">Quilometragem atual<input name="km" inputmode="numeric" placeholder="Ex.: 25.000" required></label>
    <label class="f">Número da última revisão<input name="n" inputmode="numeric" placeholder="Ex.: 2" required></label>
    <div class="two">
      <label class="f">Data da última revisão<input name="date" type="date" max="${L.todayISO()}" required></label>
      <label class="f">Km nessa revisão<input name="revKm" inputmode="numeric" required></label>
    </div>
    <div class="card"><label class="check"><input type="checkbox" name="severe" checked><span>Utilização severa<br><span class="note">Marque se o uso é principalmente em trajetos curtos, abaixo de 7-8 km. O manual reduz à metade o prazo do óleo (pág. H-2).</span></span></label></div>
    <button class="pill" style="margin-top:18px">Começar</button>
  </form>`;
}

function homeView() {
  const odo = L.currentKm(D);
  const rate = L.kmPerDay(D);
  const all = L.evaluateAll(D);
  const pending = all.filter((e) => e.level !== 'ok');
  const bills = L.billAlerts(D);
  const next = L.nextRevision(D);
  const year = Number(L.todayISO().slice(0, 4));
  const summary = L.yearSummary(D, year);
  return `
  ${head('Meu Carro', { eyebrow: esc(D.settings.name), action: `<button class="tb" data-act="settings" aria-label="Ajustes">${ICONS.gear}</button>` })}
  <section class="hero">
    <p class="lbl">Quilometragem</p>
    <p class="big">${L.fmtNum(odo, 0)}<small>km</small></p>
    ${rate ? `<p class="cap">Cerca de ${L.fmtNum(rate * 30, 0)} km por mês</p>` : ''}
    <div class="hero-actions"><button class="pill" data-act="km">Atualizar</button><button class="pill ghost" data-act="odoList">Leituras</button></div>
  </section>
  <div class="quick">
    <button data-act="fuelForm"><span class="ic orange">${ICONS.fuel}</span>Abastecer</button>
    <button data-act="serviceForm"><span class="ic blue">${ICONS.history}</span>Registrar serviço</button>
  </div>
  <h2>Atenção</h2>
  ${pending.length + bills.length ? `<div class="list">${bills.map(billRow).join('')}${pending.map(itemRow).join('')}</div>` : '<div class="list"><div class="empty">Nada pendente. Está tudo em dia.</div></div>'}
  <h2>Próxima revisão</h2>
  <div class="list"><button class="li" data-act="nextRev">
    <div><div class="title">${next.n}ª revisão</div><div class="meta">Até ${L.fmtDate(next.dueDate)} ou ${L.fmtKm(next.dueKm)}</div></div>
    <span class="value">${next.items.length} itens</span>
  </button></div>
  <h2>${year}</h2>
  <div class="stats">
    <div class="stat"><span>Total gasto</span><strong>${L.fmtBRL(summary.total)}</strong>${summary.planned ? `<span>+ ${L.fmtBRL(summary.planned)} a pagar</span>` : ''}</div>
    <div class="stat"><span>Custo por km</span><strong>${summary.costKm == null ? '—' : L.fmtBRL(summary.costKm)}</strong></div>
  </div>`;
}

function itemRow(e) {
  return `<button class="li" data-act="item" data-id="${esc(e.item.id)}">
    <div><div class="title">${esc(e.item.name)}</div><div class="meta">${esc(e.text)}</div></div>
    ${badge(e.level)}
  </button>`;
}

function billRow(b) {
  return `<button class="li" data-act="expenseForm" data-id="${esc(b.expense.id)}">
    <div><div class="title">${esc(b.expense.category)}${b.expense.note ? ` · ${esc(b.expense.note)}` : ''}</div><div class="meta">${esc(b.text)}</div></div>
    ${badge(b.level)}
  </button>`;
}

function planView() {
  const all = L.evaluateAll(D);
  const group = (title, f) => {
    const rows = all.filter(f);
    return rows.length ? `<h2>${title}</h2><div class="list">${rows.map(itemRow).join('')}</div>` : '';
  };
  return `
  ${head('Plano', { lead: 'Revisão a cada 12.000 km ou 12 meses, o que vier primeiro.', action: addBtn('customForm', 'Novo lembrete') })}
  ${group('Revisão e trocas', (e) => !e.item.owner && !e.item.isCustom)}
  ${group('Você mesmo verifica', (e) => e.item.owner)}
  ${group('Meus lembretes', (e) => e.item.isCustom)}
  <h2>Especificações do manual</h2>
  <div class="card">${SPECS.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`).join('')}</div>`;
}

function historyView() {
  const list = [...D.services].sort((a, b) => b.date.localeCompare(a.date) || b.km - a.km);
  const base = D.settings.lastRev;
  const washes = D.services.filter(L.looksLikeWash);
  const baseRegistered = D.services.some((s) => s.revision === base.n);
  const row = (s) => `<button class="li" data-act="serviceForm" data-id="${s.id}">
    <div><div class="title">${esc(serviceTitle(s))}</div><div class="meta">${L.fmtDate(s.date)} · ${L.fmtKm(s.km)}${s.shop ? ` · ${esc(s.shop)}` : ''}</div></div>
    <span class="value">${s.cost ? L.fmtBRL(s.cost) : ''}</span></button>`;
  return `
  ${head('Serviços', { action: addBtn('serviceForm', 'Registrar serviço') })}
  ${washes.length ? `<div class="banner">${washes.length === 1 ? 'Há 1 lavagem registrada' : `Há ${washes.length} lavagens registradas`} como serviço de manutenção. Em Custos elas ficam numa categoria própria e não entram no gasto com manutenção.
    <button class="btn block" data-act="moveWashes">Mover para Lavagens</button></div>` : ''}
  <h2>Histórico</h2>
  <div class="list">
    ${list.map(row).join('')}
    ${baseRegistered ? '' : `<div class="li"><div><div class="title">${base.n}ª revisão</div><div class="meta">${L.fmtDate(base.date)} · ${L.fmtKm(base.km)} · informada no cadastro</div></div></div>`}
  </div>`;
}

const serviceTitle = (s) => s.title || (s.revision ? `${s.revision}ª revisão` : 'Serviço');

function fuelView() {
  const avg = L.fuelAverages(D.fuels);
  const seg = Object.fromEntries(L.fuelSegments(D.fuels).map((s) => [s.endId, s]));
  const list = [...D.fuels].sort((a, b) => b.km - a.km);
  const cards = FUELS.map(([id, label]) => {
    const a = avg[id];
    const ref = FUEL_REFERENCE[id];
    return `<div class="stat"><span>${label}</span><strong>${a ? `${L.fmtNum(a.kml)} km/l` : '—'}</strong>
      <span>${a ? `${L.fmtBRL(a.costKm)} por km · ${a.tanks} ${a.tanks > 1 ? 'tanques' : 'tanque'}` : 'sem medição'}</span>
      <span>Ref. ${L.fmtNum(ref.cidade)} cidade · ${L.fmtNum(ref.estrada)} estrada</span></div>`;
  }).join('');
  const row = (f) => {
    const s = seg[f.id];
    return `<button class="li" data-act="fuelForm" data-id="${f.id}">
      <div><div class="title">${fuelName(f.fuel)}${f.full ? '' : ' (parcial)'}</div>
      <div class="meta">${L.fmtDate(f.date)} · ${L.fmtKm(f.km)} · ${L.fmtNum(f.liters, 2)} L${s ? ` · ${L.fmtNum(s.kml)} km/l` : ''}</div></div>
      <span class="value">${L.fmtBRL(f.total)}</span></button>`;
  };
  return `
  ${head('Consumo', { lead: 'A medição usa dois abastecimentos com tanque cheio.', action: addBtn('fuelForm', 'Novo abastecimento') })}
  <h2 style="margin-top:0">Média por combustível</h2>
  <div class="stats">${cards}</div>
  <p class="note">Referência da ficha técnica do Inmetro. Em trajetos muito curtos, é normal ficar abaixo dela.</p>
  ${fuelChart()}
  ${calcCard()}
  <h2>Abastecimentos</h2>
  <div class="list">${list.length ? list.map(row).join('') : '<div class="empty">Nenhum abastecimento registrado.</div>'}</div>`;
}

function fuelChart() {
  const segs = L.fuelSegments(D.fuels).filter((x) => x.fuel !== 'mistura');
  if (segs.length < 2) return '';
  const day = (d) => L.diffDays('2000-01-01', d);
  const series = FUELS.map(([id, name], i) => ({
    name, color: i === 0 ? '--s2' : '--s1',
    points: segs.filter((x) => x.fuel === id).map((x) => ({
      x: day(x.endDate), y: x.kml,
      tip: `${L.fmtDate(x.endDate)} · ${name}: ${L.fmtNum(x.kml)} km/l · ${L.fmtBRL(x.costKm)}/km · ${L.fmtKm(x.dist)}`,
    })),
  })).filter((x) => x.points.length);
  const first = segs.reduce((m, x) => (x.endDate < m ? x.endDate : m), segs[0].endDate);
  const last = segs.reduce((m, x) => (x.endDate > m ? x.endDate : m), segs[0].endDate);
  const short = (d) => L.fmtDate(d).slice(0, 5);
  return `<h2>Consumo por tanque</h2>
  <div class="card">${lineChart({
    series, label: 'Consumo em km/l de cada tanque medido',
    yFmt: (v) => L.fmtNum(v, Number.isInteger(Math.round(v * 1e6) / 1e5) ? 1 : 2),
    xTicks: first === last ? [{ x: day(first), label: short(first) }] : [{ x: day(first), label: short(first) }, { x: day(last), label: short(last) }],
  })}</div>`;
}

/* ---------- Calculadora etanol x gasolina ---------- */

function calcCard() {
  const last = L.lastPrices(D.fuels);
  const val = (k) => calc[k] ?? (last[k] ? L.fmtNum(last[k], 2) : '');
  return `
  <h2>Etanol ou gasolina?</h2>
  <div class="card calc">
    <div class="two">
      <label class="f">Etanol (R$/L)<input data-calc="etanol" inputmode="decimal" value="${esc(val('etanol'))}" placeholder="0,00"></label>
      <label class="f">Gasolina (R$/L)<input data-calc="gasolina" inputmode="decimal" value="${esc(val('gasolina'))}" placeholder="0,00"></label>
    </div>
    <div id="calc-out">${calcResult()}</div>
  </div>`;
}

function calcResult() {
  const last = L.lastPrices(D.fuels);
  const price = (k) => (calc[k] != null ? L.parseNum(calc[k]) : last[k] ?? null);
  const r = L.fuelRatio(D.fuels, FUEL_REFERENCE);
  const c = L.compareFuels(price('etanol'), price('gasolina'), r);
  const pct = (x) => `${L.fmtNum(x * 100, 0)}%`;
  const basis = r.source === 'medido'
    ? `Sua relação de rendimento: <strong>${pct(r.ratio)}</strong> (etanol ${L.fmtNum(r.etanol)} km/l ÷ gasolina ${L.fmtNum(r.gasolina)} km/l, médias dos últimos ${r.tanks.etanol.tanks} e ${r.tanks.gasolina.tanks} tanques medidos). Ela se ajusta a cada tanque cheio que você registra.`
    : `Usando a referência do Inmetro na cidade (${pct(r.ratio)}) porque ainda falta medir ${r.missing === 'ambos' ? 'os dois combustíveis' : `pelo menos um tanque de ${r.missing}`}. Quando houver medições dos dois, a conta passa a usar o seu consumo real.`;
  if (!c) return `<div class="verdict none">Informe os dois preços.</div><p class="note">${basis}</p>`;
  const head = c.best === 'empate' ? 'Tanto faz: o custo por km é o mesmo.'
    : `${c.best === 'etanol' ? 'Etanol' : 'Gasolina'} compensa`;
  return `<div class="verdict ${c.best}">${head}
      ${c.best === 'empate' ? '' : `<span>Economia de ${L.fmtBRL(c.savePer100)} a cada 100 km</span>`}</div>
    <div class="kv"><span>Etanol custa</span><span>${pct(c.priceRatio)} da gasolina</span></div>
    <div class="kv"><span>Etanol vale a pena até</span><span>${L.fmtBRL(c.breakEvenE)} por litro</span></div>
    <div class="kv"><span>Custo por km</span><span>E ${L.fmtBRL(c.costE)} · G ${L.fmtBRL(c.costG)}</span></div>
    <p class="note" style="margin-top:8px">${basis}</p>`;
}

function moneyView() {
  const years = L.yearsWithData(D);
  if (!years.includes(moneyYear)) moneyYear = years[0];
  const y = L.yearSummary(D, moneyYear);
  const list = D.expenses.filter((e) => e.date.startsWith(String(moneyYear))).sort((a, b) => b.date.localeCompare(a.date));
  const row = (e) => `<button class="li" data-act="expenseForm" data-id="${e.id}">
    <div><div class="title">${esc(e.category)}</div><div class="meta">${L.isPlanned(e) ? 'Vence em ' : ''}${L.fmtDate(e.date)}${e.note ? ` · ${esc(e.note)}` : ''}</div></div>
    ${L.isPlanned(e) ? `<span style="text-align:right"><span class="value">${L.fmtBRL(e.value)}</span><br><span class="badge soon">A pagar</span></span>` : `<span class="value">${L.fmtBRL(e.value)}</span>`}</button>`;
  return `
  ${head('Custos', { action: addBtn('expenseForm', 'Nova despesa') })}
  <div class="chips">${years.map((v) => `<button data-act="year" data-year="${v}" aria-pressed="${v === moneyYear}">${v}</button>`).join('')}</div>
  <div class="stats">
    <div class="stat"><span>Total pago</span><strong>${L.fmtBRL(y.total)}</strong></div>
    <div class="stat"><span>Custo por km</span><strong>${y.costKm == null ? '—' : L.fmtBRL(y.costKm)}</strong></div>
    ${y.planned ? `<div class="stat"><span>A pagar</span><strong>${L.fmtBRL(y.planned)}</strong></div>
    <div class="stat"><span>Total com o previsto</span><strong>${L.fmtBRL(y.projected)}</strong></div>` : ''}
  </div>
  <div class="card">
    <div class="kv"><span>Manutenção</span><span class="num">${L.fmtBRL(y.maintenance)}</span></div>
    <div class="kv"><span>Combustível</span><span class="num">${L.fmtBRL(y.fuel)}</span></div>
    ${Object.entries(y.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span class="num">${L.fmtBRL(v)}</span></div>`).join('')}
    <div class="kv"><span>Km rodados no ano</span><span class="num">${y.km ? L.fmtKm(y.km) : '—'}</span></div>
  </div>
  ${monthChart(y)}
  ${fipeCard()}
  ${fixedCard()}
  ${washCard()}
  ${estimateCard()}
  <h2>Despesas de ${moneyYear}</h2>
  <div class="list">${list.length ? list.map(row).join('') : '<div class="empty">Nenhuma despesa neste ano.</div>'}</div>
  <p class="note">Manutenção e combustível entram no total a partir de Serviços e Consumo. Valores a pagar não entram no total pago nem no custo por km.</p>`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function monthChart() {
  const m = L.monthlyCosts(D, moneyYear);
  const legend = [{ name: 'Combustível', color: '--s1' }, { name: 'Manutenção', color: '--s2' }, { name: 'Outras', color: '--s3' }];
  const chart = stackedBars({
    label: `Gastos por mês em ${moneyYear}`,
    legend,
    yFmt: (v) => (v >= 1000 ? `${L.fmtNum(v / 1000, v % 1000 ? 1 : 0)} mil` : L.fmtNum(v, 0)),
    groups: m.map((x, i) => ({
      label: MONTHS[i][0].toUpperCase(),
      tip: `${MONTHS[i]}/${moneyYear}: ${L.fmtBRL(x.fuel + x.maintenance + x.other)} · combustível ${L.fmtBRL(x.fuel)} · manutenção ${L.fmtBRL(x.maintenance)} · outras ${L.fmtBRL(x.other)}`,
      parts: [{ value: x.fuel, color: '--s1' }, { value: x.maintenance, color: '--s2' }, { value: x.other, color: '--s3' }],
    })),
  });
  return chart ? `<h2>Gastos por mês</h2><div class="card">${chart}</div>` : '';
}

function fipeCard() {
  const f = D.settings.fipe;
  if (!f) {
    return `<h2>Valor do carro (Fipe)</h2>
    <div class="card"><p class="note" style="margin-bottom:10px">Escolha o seu modelo na Tabela Fipe para acompanhar o valor do carro e incluir a depreciação no custo anual.</p>
    <button class="btn block" data-act="fipePicker">Escolher veículo na Fipe</button></div>`;
  }
  const cur = L.fipeCurrent(f);
  const ch = L.fipeMonthChange(f);
  const dep = L.fipeDepreciation(f);
  const seg = L.fixedCostsTable(D, ['Seguro'], [moneyYear]).totals[0];
  const pts = f.history.map((h) => ({ x: h.ref, y: h.value, tip: `${h.month}: ${L.fmtBRL(h.value)}` }));
  const chart = pts.length > 1 ? lineChart({
    series: [{ name: 'Valor Fipe', color: '--s1', points: pts }],
    label: 'Valor do carro na Tabela Fipe por mês',
    yFmt: (v) => `${L.fmtNum(v / 1000, 0)} mil`,
    xTicks: [f.history[0], f.history[f.history.length - 1]].map((h) => ({ x: h.ref, label: h.month.replace(' de ', '/').slice(0, 3) + '/' + h.month.slice(-2) })),
  }) : '';
  return `<h2>Valor do carro (Fipe)</h2>
  <div class="card">
    ${cur ? `<div class="row-between"><strong style="font-size:30px;letter-spacing:-.02em" class="num round">${L.fmtBRL(cur.value)}</strong><span class="muted small">${esc(cur.month)}</span></div>` : '<p class="muted">Sem valor consultado ainda.</p>'}
    ${ch ? `<p class="small" style="margin:2px 0 10px;color:var(${ch.diff <= 0 ? '--red' : '--green'})">${ch.diff <= 0 ? '▼' : '▲'} ${L.fmtBRL(Math.abs(ch.diff))} (${L.fmtNum(Math.abs(ch.pct) * 100, 1)}%) em relação ao mês anterior</p>` : ''}
    ${chart}
    ${dep ? `<div class="kv"><span>Depreciação estimada</span><span>${L.fmtBRL(dep.annual)} por ano · ${L.fmtBRL(dep.annual / 12)}/mês</span></div>` : ''}
    ${seg && cur ? `<div class="kv"><span>Seguro de ${moneyYear}</span><span>${L.fmtNum((seg / cur.value) * 100, 1)}% do valor Fipe</span></div>` : ''}
    <p class="note" style="margin-top:8px">${esc(f.model)} ${f.modelYear} · código ${esc(f.codeFipe)}.
    ${dep?.method === 'idade' ? `A depreciação compara com o mesmo modelo ${dep.olderYear.modelYear} na tabela de hoje (${L.fmtBRL(dep.olderYear.value)}). Depois de 12 meses de histórico guardado, passa a usar a queda real do seu carro.` : dep?.method === 'historico' ? `Depreciação calculada pela queda real desde ${esc(dep.from.month)}.` : ''}
    ${f.checkedAt ? `Consultado em ${L.fmtDate(f.checkedAt)}.` : ''}</p>
    <div class="btn-row"><button class="btn" data-act="fipeUpdate">Atualizar</button><button class="btn" data-act="fipePicker">Trocar veículo</button></div>
  </div>`;
}

function fixedCard() {
  const years = [moneyYear, moneyYear + 1];
  const t = L.fixedCostsTable(D, FIXED_CATS, years);
  const cell = (cat, c, i) => {
    if (!c.count) {
      // Sugere o valor do ano anterior ao lançar o previsto.
      const prev = i > 0 ? t.rows.find((r) => r.cat === cat).cells[i - 1] : null;
      return `<button class="cell add" data-act="expenseForm" data-category="${esc(cat)}" data-year="${c.year}" ${prev?.last ? `data-from="${esc(prev.last.id)}"` : ''}>+ Lançar</button>`;
    }
    const tag = c.planned && c.paid ? 'parte a pagar' : c.planned ? 'a pagar' : 'pago';
    return `<button class="cell ${c.planned ? 'planned' : ''}" data-act="expenseForm" data-id="${esc(c.last.id)}">${L.fmtBRL(c.total)}<small>${tag}${c.count > 1 ? ` · ${c.count} parcelas` : ''}</small></button>`;
  };
  // Só compara os anos quando o segundo já tem tudo o que o primeiro teve.
  const complete = t.rows.every((r) => !r.cells[0].count || r.cells[1].count);
  const diff = complete && t.totals[0] && t.totals[1] ? (t.totals[1] - t.totals[0]) / t.totals[0] : null;
  const missing = t.rows.filter((r) => r.cells[0].count && !r.cells[1].count).map((r) => r.cat);
  return `
  <h2>IPVA, licenciamento e seguro</h2>
  <div class="card">
    <div class="fixed">
      <span class="hd">Item</span><span class="hd">${years[0]}</span><span class="hd">${years[1]}</span>
      ${t.rows.map((r) => `<span class="cat">${esc(r.cat)}</span>${r.cells.map((c, i) => cell(r.cat, c, i)).join('')}`).join('')}
      <span class="tot">Total</span><span class="tot">${L.fmtBRL(t.totals[0])}</span><span class="tot">${L.fmtBRL(t.totals[1])}</span>
    </div>
    ${diff != null ? `<p class="note" style="margin-top:8px">${diff >= 0 ? 'Aumento' : 'Redução'} de ${L.fmtNum(Math.abs(diff) * 100, 1)}% de ${years[0]} para ${years[1]}.</p>`
      : missing.length && t.totals[1] ? `<p class="note" style="margin-top:8px">Falta lançar ${missing.join(' e ').toLowerCase()} de ${years[1]} para comparar os anos.</p>` : ''}
    <p class="note" style="margin-top:8px">Toque num valor para editar. Lance como "a pagar" com a data de vencimento e o app avisa 30 dias antes. IPVA e seguro podem ser lançados parcelados: escolha o número de parcelas e o app cria uma despesa por mês, todas contadas no ano da 1ª parcela.</p>
  </div>`;
}

function washCard() {
  const w = L.washSummary(D, moneyYear, WASH_CAT);
  const since = w.last ? L.diffDays(w.last.date, L.todayISO()) : null;
  return `
  <h2>Lavagens</h2>
  <div class="card">
    <div class="kv"><span>Em ${moneyYear}</span><span>${w.count ? `${w.count} ${w.count > 1 ? 'lavagens' : 'lavagem'} · ${L.fmtBRL(w.total)}` : 'Nenhuma'}</span></div>
    ${w.avg ? `<div class="kv"><span>Média por lavagem</span><span>${L.fmtBRL(w.avg)}</span></div>` : ''}
    <div class="kv"><span>Última</span><span>${w.last ? `${L.fmtDate(w.last.date)}${since > 0 ? ` · há ${since} ${since > 1 ? 'dias' : 'dia'}` : ' · hoje'}` : '—'}</span></div>
    <button class="btn block" style="margin-top:10px" data-act="expenseForm" data-category="${WASH_CAT}" data-wash="1">Registrar lavagem</button>
  </div>`;
}

function estimateCard() {
  const a = L.annualEstimate(D, FIXED_CATS);
  const fixedRows = a.fixed.map((f) => `<div class="kv"><span>${esc(f.cat)}${f.year ? ` (${f.year})` : ''}</span><span class="num">${f.value == null ? 'não lançado' : L.fmtBRL(f.value)}</span></div>`).join('');
  return `
  <h2>Custo anual estimado</h2>
  <div class="card">
    ${fixedRows}
    <div class="kv"><span>Combustível${a.annualKm ? `<br><small>${L.fmtKm(a.annualKm)} por ano</small>` : ''}</span><span class="num">${a.fuel == null ? 'faltam medições' : L.fmtBRL(a.fuel)}</span></div>
    <div class="kv"><span>Manutenção (12 meses)</span><span class="num">${L.fmtBRL(a.maintenance)}</span></div>
    <div class="kv"><span>Outras despesas (12 meses)</span><span class="num">${L.fmtBRL(a.other)}</span></div>
    <div class="kv"><span>Depreciação (Fipe)</span><span class="num">${a.depreciation == null ? 'Fipe não configurada' : L.fmtBRL(a.depreciation)}</span></div>
    <div class="kv"><span><strong style="color:var(--ink)">Total por ano</strong></span><span class="num"><strong>${L.fmtBRL(a.total)}</strong></span></div>
    <div class="kv"><span>Por mês</span><span class="num">${L.fmtBRL(a.total / 12)}</span></div>
    <p class="note" style="margin-top:8px">IPVA, licenciamento e seguro usam o ano mais recente lançado, pago ou previsto. O combustível usa o seu custo por km dos últimos 12 meses multiplicado pela sua média de km. A depreciação vem da Tabela Fipe. Parcela de financiamento não entra.</p>
  </div>`;
}

const VIEWS = { home: homeView, plan: planView, history: historyView, fuel: fuelView, money: moneyView };

/* ---------- Formulários ---------- */

const sheetHead = (title, left, right) => `<header><span class="grab"></span>${left}<h2 id="sheet-title">${esc(title)}</h2>${right}</header>`;

function openPanel(title, body) {
  const d = $('#sheet');
  d.innerHTML = `<div class="sheet-body">${sheetHead(title, '<span></span>', '<button type="button" class="nb strong" data-act="closeSheet">OK</button>')}<div class="scroll">${body}</div></div>`;
  if (!d.open) d.showModal();
  $('.scroll', d).scrollTop = 0;
}

/**
 * Abre um formulário. onSubmit devolve texto para mostrar erro, ou nada para
 * salvar, fechar e atualizar a tela.
 */
function openForm(title, fields, { submit = 'Salvar', onSubmit, onDelete, onReady } = {}) {
  const d = $('#sheet');
  d.innerHTML = `<form novalidate>${sheetHead(title, '<button type="button" class="nb" data-act="closeSheet">Cancelar</button>', `<button class="nb strong">${submit.length > 10 ? 'Salvar' : esc(submit)}</button>`)}
    <div class="scroll"><div id="form-err" class="err" hidden></div>${fields}
    ${onDelete ? '<div class="list" style="margin-top:24px"><button type="button" class="li danger" id="form-del">Excluir</button></div>' : ''}</div></form>`;
  const form = $('form', d);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = await onSubmit(new FormData(form), form);
    if (err) {
      const box = $('#form-err', d);
      box.textContent = err;
      box.hidden = false;
      $('.scroll', d).scrollTop = 0;
      return;
    }
    d.close();
    await refresh();
  });
  if (onDelete) {
    $('#form-del', d).addEventListener('click', async () => {
      if (!confirm('Excluir este registro? Essa ação não pode ser desfeita.')) return;
      await onDelete();
      d.close();
      await refresh();
    });
  }
  if (!d.open) d.showModal();
  $('.scroll', d).scrollTop = 0;
  onReady?.(form);
}

/** Confere a km contra as leituras vizinhas. Devolve true se o usuário quiser corrigir. */
function kmLooksWrong(km, date, excludeId = null) {
  const c = L.kmCheck(D, km, date, excludeId);
  if (!c) return false;
  const ref = `${L.fmtKm(c.ref.km)} em ${L.fmtDate(c.ref.date)}`;
  const msg = c.kind === 'low' ? `Essa quilometragem é menor que uma leitura anterior (${ref}).`
    : c.kind === 'high' ? `Essa quilometragem está ${L.fmtKm(km - c.ref.km)} acima da leitura anterior (${ref}). Pode ser erro de digitação.`
    : `Essa quilometragem é maior que uma leitura posterior (${ref}).`;
  return !confirm(`${msg} Salvar mesmo assim?`);
}

const SOURCE = { odometer: 'Atualização', fuels: 'Abastecimento', services: 'Serviço', setup: 'Cadastro no app', lastRev: 'Última revisão (cadastro)' };
const SOURCE_ACT = { odometer: 'km', fuels: 'fuelForm', services: 'serviceForm' };

function odometerPanel() {
  const pts = [...L.kmPoints(D)].reverse();
  const odo = L.currentKm(D);
  openPanel('Leituras de km', `
    <p class="note" style="margin-bottom:12px">A quilometragem atual é a maior leitura registrada. Se algum valor estiver errado, toque nele para corrigir ou excluir.</p>
    <div class="list">${pts.map((p) => {
      const act = SOURCE_ACT[p.source] ?? 'settings';
      return `<button class="li" data-act="${act}" ${p.id ? `data-id="${esc(p.id)}"` : ''}>
        <div><div class="title">${L.fmtKm(p.km)}${p.km === odo ? ' <span class="badge ok">atual</span>' : ''}</div><div class="meta">${L.fmtDate(p.date)} · ${SOURCE[p.source]}</div></div></button>`;
    }).join('')}</div>`);
}

function kmForm({ id } = {}) {
  const o = D.odometer.find((x) => x.id === id);
  openForm(o ? 'Editar leitura' : 'Atualizar quilometragem', `
    <label class="f">Quilometragem no painel<input name="km" inputmode="numeric" value="${o?.km ?? L.currentKm(D)}" autocomplete="off"></label>
    <label class="f">Data<input name="date" type="date" value="${o?.date ?? L.todayISO()}" max="${L.todayISO()}"></label>`, {
    onSubmit: async (fd) => {
      const km = L.parseKm(fd.get('km'));
      const date = fd.get('date');
      if (!km || !date) return 'Informe a quilometragem e a data.';
      if (kmLooksWrong(km, date, o?.id)) return 'Confira a quilometragem.';
      await db.put('odometer', { ...(o ?? {}), km, date });
    },
    onDelete: o ? () => db.remove('odometer', o.id) : null,
  });
}

function fuelForm({ id } = {}) {
  const f = D.fuels.find((x) => x.id === id);
  const today = L.todayISO();
  openForm(f ? 'Editar abastecimento' : 'Novo abastecimento', `
    <div class="two">
      <label class="f">Data<input name="date" type="date" max="${today}" value="${f?.date ?? today}"></label>
      <label class="f">Km no painel<input name="km" inputmode="numeric" value="${f?.km ?? L.currentKm(D)}"></label>
    </div>
    <label class="f">Combustível<select name="fuel">${FUELS.map(([v, n]) => `<option value="${v}" ${(f?.fuel ?? lastFuel()) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="two">
      <label class="f">Litros<input name="liters" inputmode="decimal" value="${f ? L.fmtNum(f.liters, 2) : ''}" placeholder="0,00"></label>
      <label class="f">Valor total (R$)<input name="total" inputmode="decimal" value="${f ? L.fmtNum(f.total, 2) : ''}" placeholder="0,00"></label>
    </div>
    <p id="price" class="note" style="margin:-6px 0 12px"></p>
    <div class="card"><label class="check"><input type="checkbox" name="full" ${f ? (f.full ? 'checked' : '') : 'checked'}><span>Tanque cheio<br><span class="note">Necessário para calcular o consumo.</span></span></label></div>`, {
    onReady: (form) => {
      const show = () => {
        const l = L.parseNum(form.liters.value);
        const t = L.parseNum(form.total.value);
        $('#price', form).textContent = l && t ? `Preço: ${L.fmtBRL(t / l)} por litro` : '';
      };
      form.addEventListener('input', show);
      show();
    },
    onSubmit: async (fd, form) => {
      const km = L.parseKm(fd.get('km'));
      const liters = L.parseNum(fd.get('liters'));
      const total = L.parseNum(fd.get('total'));
      const date = fd.get('date');
      if (!date || !km) return 'Informe a data e a quilometragem.';
      if (!liters || liters <= 0 || !total || total <= 0) return 'Informe os litros e o valor pago.';
      if (liters > 55 && !confirm(`${L.fmtNum(liters, 2)} L é mais que os 55 L do tanque. Salvar mesmo assim?`)) return 'Confira os litros.';
      if (kmLooksWrong(km, date, f?.id)) return 'Confira a quilometragem.';
      await db.put('fuels', { ...(f ?? {}), date, km, liters, total, fuel: fd.get('fuel'), full: form.full.checked });
    },
    onDelete: f ? () => db.remove('fuels', f.id) : null,
  });
}

function lastFuel() {
  const last = [...D.fuels].sort((a, b) => b.km - a.km)[0];
  return last?.fuel ?? 'gasolina';
}

const INSTALLMENT_CATS = ['IPVA', 'Seguro'];

function expenseForm({ id, category, year, from, wash } = {}) {
  const e = D.expenses.find((x) => x.id === id);
  const src = D.expenses.find((x) => x.id === from);
  const today = L.todayISO();
  // Lançamento de um ano futuro já vem como "a pagar", com valor e data do ano anterior.
  const futureYear = year && Number(year) > Number(today.slice(0, 4));
  const planned = e ? L.isPlanned(e) : !!futureYear;
  const cat = e?.category ?? category ?? (wash ? WASH_CAT : EXPENSE_CATS[0]);
  const date = e?.date ?? (src ? `${year}${src.date.slice(4)}` : year && year !== today.slice(0, 4) ? `${year}-01-31` : today);
  // Ao copiar de um ano parcelado, sugere o total do ano e o mesmo número de parcelas.
  const srcGroup = src?.group ? D.expenses.filter((x) => x.group === src.group) : null;
  const srcFirst = srcGroup ? srcGroup.sort((a, b) => a.date.localeCompare(b.date))[0] : null;
  const value = e?.value ?? (srcGroup ? srcGroup.reduce((s, x) => s + x.value, 0) : src?.value) ?? null;
  const note = e?.note ?? (src ? L.stripInstallment(src.note) : '');
  const nParcels = srcGroup ? srcGroup.length : 1;
  const firstDate = srcFirst && !e ? `${year}${srcFirst.date.slice(4)}` : date;
  const group = e?.group ? D.expenses.filter((x) => x.group === e.group) : [];
  const canSplit = !e;
  openForm(e ? 'Editar despesa' : wash ? 'Nova lavagem' : 'Nova despesa', `
    <label class="f">Categoria<select name="category">${EXPENSE_CATS.map((c) => `<option ${cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    <label class="f">Situação<select name="status">
      <option value="paid" ${planned ? '' : 'selected'}>Pago</option>
      <option value="planned" ${planned ? 'selected' : ''}>A pagar (previsto)</option>
    </select></label>
    ${canSplit ? `<label class="f" id="parcels-row" ${INSTALLMENT_CATS.includes(cat) ? '' : 'hidden'}>Pagamento<select name="parcels">
      ${Array.from({ length: 12 }, (_, i) => i + 1).map((n) => `<option value="${n}" ${n === nParcels ? 'selected' : ''}>${n === 1 ? 'À vista (1x)' : `Parcelado em ${n}x`}</option>`).join('')}
    </select></label>` : ''}
    <div class="two">
      <label class="f"><span id="date-label">${planned ? 'Vencimento' : 'Data'}</span><input name="date" type="date" value="${firstDate}"></label>
      <label class="f"><span id="value-label">Valor (R$)</span><input name="value" inputmode="decimal" value="${value != null ? L.fmtNum(value, 2) : ''}" placeholder="0,00"></label>
    </div>
    <p id="parcels-info" class="note" style="margin:-6px 0 12px" hidden></p>
    ${src && !e ? `<p class="note" style="margin:-6px 0 12px">Valor e data copiados de ${src.date.slice(0, 4)}. Ajuste quando sair o valor oficial.</p>` : ''}
    ${group.length > 1 ? `<p class="note" style="margin:-6px 0 12px">Esta é uma parcela de ${group.length} (total ${L.fmtBRL(group.reduce((s, x) => s + x.value, 0))}). A edição vale só para esta parcela.</p>` : ''}
    <label class="f">Observação<input name="note" value="${esc(note)}" placeholder="${cat === 'Seguro' ? 'Ex.: seguradora' : cat === WASH_CAT ? 'Ex.: completa, lava-jato' : ''}"></label>
    ${e && L.isPlanned(e) ? '<button type="button" class="btn block" id="mark-paid" style="margin-bottom:10px">Marcar como pago hoje</button>' : ''}`, {
    onReady: (form) => {
      const parcels = () => (form.parcels && !$('#parcels-row', form).hidden ? Number(form.parcels.value) : 1);
      const update = () => {
        const n = parcels();
        const planned = form.status.value === 'planned';
        $('#date-label', form).textContent = n > 1 ? (planned ? '1º vencimento' : '1ª parcela') : planned ? 'Vencimento' : 'Data';
        $('#value-label', form).textContent = n > 1 ? 'Valor total (R$)' : 'Valor (R$)';
        const info = $('#parcels-info', form);
        const v = L.parseNum(form.value.value);
        info.hidden = n < 2;
        if (n > 1) {
          const parts = v > 0 ? L.splitInstallments(v, n) : null;
          const last = form.date.value ? L.addMonths(form.date.value, n - 1) : null;
          info.textContent = `${parts ? `${n}x de ${L.fmtBRL(parts[parts.length - 1])}${parts[0] !== parts[parts.length - 1] ? ` (1ª de ${L.fmtBRL(parts[0])})` : ''}` : `${n} parcelas`}, todo mês${last ? ` até ${L.fmtDate(last)}` : ''}. Parcelas com vencimento futuro ficam "a pagar" e o app avisa antes de cada uma.`;
        }
      };
      form.category.addEventListener('change', () => {
        const row = $('#parcels-row', form);
        if (row) row.hidden = !INSTALLMENT_CATS.includes(form.category.value);
        update();
      });
      form.addEventListener('input', update);
      form.addEventListener('change', update);
      update();
      $('#mark-paid', form)?.addEventListener('click', () => {
        form.status.value = 'paid';
        form.date.value = L.todayISO();
        $('#date-label', form).textContent = 'Data';
        form.requestSubmit();
      });
    },
    onSubmit: async (fd, form) => {
      const v = L.parseNum(fd.get('value'));
      const d = fd.get('date');
      const status = fd.get('status');
      const category = fd.get('category');
      const noteTxt = fd.get('note').trim();
      if (!d || !v || v <= 0) return 'Informe a data e o valor.';
      if (status === 'paid' && d > L.todayISO()) return 'Um pagamento feito não pode ter data futura. Se ainda vai pagar, escolha "A pagar".';
      const n = canSplit && INSTALLMENT_CATS.includes(category) && !$('#parcels-row', form).hidden ? Number(fd.get('parcels')) || 1 : 1;
      if (n > 1) {
        const now = L.todayISO();
        const g = db.newId();
        const refYear = Number(d.slice(0, 4));
        const parts = L.splitInstallments(v, n);
        for (let i = 0; i < n; i++) {
          const date = L.addMonths(d, i);
          // "Pago" vale para as parcelas já vencidas; as futuras ficam a pagar.
          const st = status === 'paid' && date <= now ? 'paid' : 'planned';
          const tag = `parcela ${i + 1}/${n}`;
          await db.put('expenses', { date, value: parts[i], category, note: noteTxt ? `${noteTxt} · ${tag}` : tag, status: st, group: g, refYear });
        }
        return;
      }
      await db.put('expenses', { ...(e ?? {}), date: d, value: v, category, note: noteTxt, status });
    },
    onDelete: e ? async () => {
      if (group.length > 1 && confirm(`Excluir também as outras ${group.length - 1} parcelas deste lançamento? Cancelar exclui só esta parcela.`)) {
        for (const x of group) await db.remove('expenses', x.id);
      } else {
        await db.remove('expenses', e.id);
      }
    } : null,
  });
}

/** Move lavagens lançadas como serviço para despesas da categoria Lavagem. */
async function moveWashes({ id } = {}) {
  const list = id ? D.services.filter((s) => s.id === id) : D.services.filter(L.looksLikeWash);
  if (!list.length) return;
  const total = list.reduce((s, x) => s + (x.cost || 0), 0);
  if (!confirm(`Mover ${list.length === 1 ? '1 registro' : `${list.length} registros`} (${L.fmtBRL(total)}) de Serviços para a categoria Lavagem em Custos?`)) return;
  for (const s of list) {
    const note = [s.title, s.shop, s.notes].filter(Boolean).join(' · ');
    await db.put('expenses', { date: s.date, value: s.cost || 0, category: WASH_CAT, note, status: 'paid' });
    await db.remove('services', s.id);
  }
  if ($('#sheet').open) $('#sheet').close();
  route = 'money';
  await refresh();
  scrollTo(0, 0);
}

function serviceForm({ id, item } = {}) {
  const s = D.services.find((x) => x.id === id);
  const today = L.todayISO();
  const next = L.nextRevision(D).n;
  const ticked = new Set(s?.items ?? (item ? [item] : []));
  let photos = [...(s?.photos ?? [])];
  const items = L.allItems(D);

  const drawPhotos = (form) => {
    $('#photos', form).innerHTML = photos.map((p, i) => `<div class="photo"><img src="${p}" alt="Comprovante ${i + 1}"><button type="button" data-remove="${i}" aria-label="Remover foto ${i + 1}">×</button></div>`).join('');
  };

  openForm(s ? 'Editar serviço' : 'Registrar serviço', `
    <div class="two">
      <label class="f">Data<input name="date" type="date" max="${today}" value="${s?.date ?? today}"></label>
      <label class="f">Km no painel<input name="km" inputmode="numeric" value="${s?.km ?? L.currentKm(D)}"></label>
    </div>
    <label class="f">Tipo<select name="revision">
      <option value="">Serviço avulso</option>
      ${Array.from(new Set([next, ...(s?.revision ? [s.revision] : []), ...Array.from({ length: next - 1 }, (_, i) => next - 1 - i)])).map((n) => `<option value="${n}" ${s?.revision === n ? 'selected' : ''}>${n}ª revisão${n < next ? ' (anterior)' : ''}</option>`).join('')}
    </select></label>
    <label class="f">Descrição<input name="title" value="${esc(s?.title)}" placeholder="Ex.: Troca de óleo"></label>
    <div class="two">
      <label class="f">Oficina<input name="shop" value="${esc(s?.shop)}"></label>
      <label class="f">Custo (R$)<input name="cost" inputmode="decimal" value="${s?.cost ? L.fmtNum(s.cost, 2) : ''}" placeholder="0,00"></label>
    </div>
    <label class="f">Observações<textarea name="notes">${esc(s?.notes)}</textarea></label>
    <label class="f">Fotos e notas fiscais<input id="photo-input" type="file" accept="image/*" multiple></label>
    <div id="photos" class="photos" style="margin-bottom:14px"></div>
    ${s && L.looksLikeWash(s) ? `<div class="banner">Isto parece uma lavagem. Em Custos ela fica na categoria Lavagens.<button type="button" class="btn block" data-act="moveWashes" data-id="${esc(s.id)}">Mover para Lavagens</button></div>` : ''}
    <h2 style="margin-top:6px">Itens feitos neste serviço</h2>
    <div class="card" id="item-list">${items.map((i) => `<label class="check"><input type="checkbox" name="item" value="${esc(i.id)}" ${ticked.has(i.id) ? 'checked' : ''}><span>${esc(i.name)}<br><span class="note">${esc(i.kind)}</span></span></label>`).join('')}</div>`, {
    onReady: (form) => {
      drawPhotos(form);
      form.revision.addEventListener('change', () => {
        const n = Number(form.revision.value);
        if (!n) return;
        const expected = new Set(PLAN.filter((i) => i.every && n % i.every === 0).map((i) => i.id));
        form.querySelectorAll('input[name=item]').forEach((c) => { if (expected.has(c.value)) c.checked = true; });
      });
      $('#photo-input', form).addEventListener('change', async (ev) => {
        for (const file of ev.target.files) {
          try { photos.push(await shrinkImage(file)); } catch { alert('Não foi possível ler uma das fotos.'); }
        }
        ev.target.value = '';
        drawPhotos(form);
      });
      $('#photos', form).addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-remove]');
        if (!b) return;
        photos.splice(Number(b.dataset.remove), 1);
        drawPhotos(form);
      });
    },
    onSubmit: async (fd) => {
      const km = L.parseKm(fd.get('km'));
      const date = fd.get('date');
      if (!date || !km) return 'Informe a data e a quilometragem.';
      const chosen = fd.getAll('item');
      const revision = Number(fd.get('revision')) || null;
      const title = fd.get('title').trim();
      if (!revision && !title && !chosen.length) return 'Marque um item feito ou escreva uma descrição.';
      const rawCost = fd.get('cost');
      const cost = rawCost.trim() ? L.parseNum(rawCost) : 0;
      if (cost == null || cost < 0) return 'Confira o custo.';
      if (kmLooksWrong(km, date, s?.id)) return 'Confira a quilometragem.';
      await db.put('services', { ...(s ?? {}), date, km, revision, title, shop: fd.get('shop').trim(), cost, notes: fd.get('notes').trim(), items: chosen, photos });
    },
    onDelete: s ? () => db.remove('services', s.id) : null,
  });
}

function shrinkImage(file, max = 1280) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem')); };
    img.src = url;
  });
}

function customForm({ id } = {}) {
  const c = D.custom.find((x) => x.id === id);
  const today = L.todayISO();
  openForm(c ? 'Editar lembrete' : 'Novo lembrete', `
    <label class="f">Nome<input name="name" value="${esc(c?.name)}" placeholder="Ex.: IPVA, seguro, rodízio de pneus"></label>
    <div class="two">
      <label class="f">A cada (meses)<input name="months" inputmode="numeric" value="${c?.months ?? ''}"></label>
      <label class="f">A cada (km)<input name="km" inputmode="numeric" value="${c?.km ?? ''}"></label>
    </div>
    <div class="two">
      <label class="f">Última vez em<input name="baseDate" type="date" value="${c?.baseDate ?? today}"></label>
      <label class="f">Km na última vez<input name="baseKm" inputmode="numeric" value="${c?.baseKm ?? L.currentKm(D)}"></label>
    </div>
    <p class="note">Preencha meses, km ou os dois. Vale o que vencer primeiro.</p>`, {
    submit: 'Salvar lembrete',
    onSubmit: async (fd) => {
      const name = fd.get('name').trim();
      const months = L.parseKm(fd.get('months'));
      const km = L.parseKm(fd.get('km'));
      if (!name) return 'Dê um nome ao lembrete.';
      if (!months && !km) return 'Informe o intervalo em meses ou em km.';
      if (!fd.get('baseDate')) return 'Informe a data da última vez.';
      await db.put('custom', { ...(c ?? {}), name, months, km, baseDate: fd.get('baseDate'), baseKm: L.parseKm(fd.get('baseKm')) ?? 0 });
    },
    onDelete: c ? () => db.remove('custom', c.id) : null,
  });
}

function itemPanel({ id }) {
  const item = L.allItems(D).find((i) => i.id === id);
  if (!item) return;
  const e = L.evaluate(item, D);
  const when = [];
  if (e.interval.months) when.push(`${e.interval.months} meses`);
  if (e.interval.km) when.push(L.fmtKm(e.interval.km));
  const predicted = !e.unknown && e.dueKm != null ? L.predictDateForKm(e.dueKm, D) : null;
  const done = e.done;
  const severeNote = item.severe && D.settings.severeOil ? '<p class="note" style="margin-top:10px">Prazo reduzido à metade por utilização severa (manual, pág. H-2). Altere em Ajustes.</p>' : '';
  openPanel(item.name, `
    <div class="card">
      <div class="row-between" style="margin-bottom:8px">${badge(e.level)}<span class="muted small">${esc(item.kind)}</span></div>
      <p>${esc(e.text)}</p>${severeNote}
    </div>
    <div class="card">
      <div class="kv"><span>Frequência</span><span>${when.length ? `A cada ${when.join(' ou ')}` : '—'}</span></div>
      <div class="kv"><span>Última vez</span><span>${done ? `${L.fmtDate(done.date)} · ${L.fmtKm(done.km)}` : 'Sem registro no app'}</span></div>
      ${e.dueDate ? `<div class="kv"><span>Vence em</span><span>${L.fmtDate(e.dueDate)}</span></div>` : ''}
      ${e.dueKm != null ? `<div class="kv"><span>Ou aos</span><span>${L.fmtKm(e.dueKm)}</span></div>` : ''}
      ${predicted ? `<div class="kv"><span>Essa km, no seu ritmo</span><span>${L.fmtDate(predicted)}</span></div>` : ''}
      ${item.ref ? `<div class="kv"><span>Manual</span><span>Pág. ${esc(item.ref)}</span></div>` : ''}
    </div>
    ${item.note ? `<p class="note" style="margin-bottom:14px">${esc(item.note)}</p>` : ''}
    <button class="btn primary block" data-act="serviceForm" data-item="${esc(item.id)}">Registrar execução</button>
    ${item.isCustom ? `<button class="btn block" style="margin-top:10px" data-act="customForm" data-id="${esc(item.id)}">Editar lembrete</button>` : ''}`);
}

function nextRevPanel() {
  const next = L.nextRevision(D);
  openPanel(`${next.n}ª revisão`, `
    <div class="card">
      <div class="kv"><span>Prazo</span><span>${L.fmtDate(next.dueDate)}</span></div>
      <div class="kv"><span>Ou aos</span><span>${L.fmtKm(next.dueKm)}</span></div>
      <div class="kv"><span>Tolerância</span><span>30 dias ou 1.000 km</span></div>
    </div>
    <h2>O que inclui</h2>
    <div class="list">${next.items.map((i) => `<div class="li"><div><div class="title">${esc(i.name)}</div><div class="meta">${esc(i.kind)}</div></div></div>`).join('')}</div>
    <p class="note">O fluido de freio segue prazo próprio: 24 meses ou 36.000 km. Com utilização severa ligada, o óleo vence antes da revisão; o prazo dele aparece na tela de Plano.</p>`);
}

function settingsPanel() {
  const s = D.settings;
  openForm('Ajustes', `
    <label class="f">Veículo<input name="name" value="${esc(s.name)}"></label>
    <label class="f">Placa (opcional)<input name="plate" value="${esc(s.plate)}" autocapitalize="characters"></label>
    <label class="f">Início de uso do carro<input name="startDate" type="date" value="${s.startDate}"><small>Estimado pelas revisões. Se souber a data real, corrija: ela define os prazos por tempo de correias e arrefecimento.</small></label>
    <h2>Dados do cadastro</h2>
    <div class="two">
      <label class="f">Km no cadastro<input name="setupKm" inputmode="numeric" value="${s.setupKm}"></label>
      <label class="f">Data do cadastro<input name="setupDate" type="date" value="${s.setupDate}" max="${L.todayISO()}"></label>
    </div>
    <label class="f">Nº da última revisão antes do app<input name="revN" inputmode="numeric" value="${s.lastRev.n}"></label>
    <div class="two">
      <label class="f">Data dessa revisão<input name="revDate" type="date" value="${s.lastRev.date}" max="${L.todayISO()}"></label>
      <label class="f">Km dessa revisão<input name="revKm" inputmode="numeric" value="${s.lastRev.km}"></label>
    </div>
    <div class="card"><label class="check"><input type="checkbox" name="severe" ${s.severeOil ? 'checked' : ''}><span>Utilização severa<br><span class="note">Prazo do óleo pela metade: 6.000 km ou 6 meses. Trajetos curtos e repetidos, abaixo de 7-8 km (manual, pág. H-2).</span></span></label></div>
    <h2>Tabela Fipe</h2>
    <p class="note" style="margin-bottom:10px">${s.fipe ? `${esc(s.fipe.model)} ${s.fipe.modelYear} · código ${esc(s.fipe.codeFipe)}` : 'Nenhum veículo escolhido.'}</p>
    <button type="button" class="btn block" data-act="fipePicker">${s.fipe ? 'Trocar veículo' : 'Escolher veículo na Fipe'}</button>
    <h2>Recall</h2>
    <label class="f">Chassi (VIN)<input name="vin" value="${esc(s.vin)}" maxlength="17" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="17 caracteres"><small>Fica no documento do carro (CRLV) e gravado no para-brisa. Fica guardado só neste iPhone.</small></label>
    <p class="note" style="margin-bottom:10px">${s.lastRecallCheck ? `Última consulta: ${L.fmtDate(s.lastRecallCheck)}.` : 'Nenhuma consulta registrada.'} O app lembra de consultar de novo a cada 6 meses.</p>
    <a class="btn block" data-act="recallCheck" href="https://portalservicos.senatran.serpro.gov.br/" target="_blank" rel="noopener">Consultar na Senatran</a>
    <a class="btn block" style="margin-top:10px" data-act="recallCheck" href="https://www.jeep.com.br/" target="_blank" rel="noopener">Site da Jeep</a>
    <a class="btn block" style="margin-top:10px" data-act="recallCheck" href="tel:08007037150">Ligar para a Jeep (0800 703 7150)</a>
    <p class="note" style="margin-top:8px">Ao tocar, o chassi é copiado para colar no site. Na Senatran, entre com a conta gov.br e procure a consulta de recall.</p>
    <h2>Seus dados</h2>
    <p class="note" style="margin-bottom:10px">Tudo fica só neste iPhone. Salve o backup no iCloud Drive para não perder os dados se o app for removido ou o iOS limpar o armazenamento.${s.lastBackup ? ` Último backup: ${L.fmtDate(s.lastBackup)}.` : ' Nenhum backup feito ainda.'}</p>
    <button type="button" class="btn block" data-act="backup">Fazer backup</button>
    <label class="btn block" style="margin-top:10px">Restaurar backup<input type="file" id="restore" accept="application/json,.json" hidden></label>
    <p class="note" style="margin-top:18px">Plano baseado no manual do proprietário Jeep Compass 2023. Em caso de dúvida, vale o manual e a orientação da concessionária.</p>`, {
    onReady: (form) => { $('#restore', form).addEventListener('change', restore); },
    onSubmit: async (fd, form) => {
      if (!fd.get('startDate')) return 'Informe o início de uso do carro.';
      const setupKm = L.parseKm(fd.get('setupKm'));
      const revN = L.parseKm(fd.get('revN'));
      const revKm = L.parseKm(fd.get('revKm'));
      if (!setupKm || !fd.get('setupDate') || !revN || revKm == null || !fd.get('revDate')) return 'Preencha os dados do cadastro.';
      if (revKm > setupKm) return 'A km da última revisão não pode ser maior que a km do cadastro.';
      const vin = fd.get('vin').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (vin && vin.length !== 17) return 'O chassi tem 17 caracteres. Confira ou deixe em branco.';
      await db.saveSettings({
        ...D.settings, vin, name: fd.get('name').trim() || s.name, plate: fd.get('plate').trim(), startDate: fd.get('startDate'), severeOil: form.severe.checked,
        setupKm, setupDate: fd.get('setupDate'), lastRev: { n: revN, date: fd.get('revDate'), km: revKm },
      });
    },
  });
}

async function backup() {
  const name = `meu-carro-backup-${L.todayISO()}.json`;
  const json = JSON.stringify(db.makeBackup(D));
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Backup do Meu Carro' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    alert('Não foi possível gerar o backup.');
    return;
  }
  await db.saveSettings({ ...D.settings, lastBackup: L.todayISO() });
  $('#sheet').close();
  await refresh();
}

async function restore(ev) {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    db.validateBackup(parsed);
    if (!confirm(`Substituir todos os dados atuais pelo backup de ${new Date(parsed.exportedAt).toLocaleDateString('pt-BR')}?`)) return;
    await db.restoreBackup(parsed);
    $('#sheet').close();
    await refresh();
    alert('Backup restaurado.');
  } catch (err) {
    alert(err instanceof SyntaxError ? 'Este arquivo não é um backup válido.' : err.message);
  }
}

/* ---------- Fipe ---------- */

const FIPE_DAYS = 7;

function fipePicker() {
  openPanel('Escolher veículo na Fipe', `
    <p class="note" style="margin-bottom:12px">Escolha marca, modelo e ano exatamente como aparecem na Tabela Fipe.</p>
    <label class="f">Marca<select id="fp-brand"><option>Carregando…</option></select></label>
    <label class="f">Modelo<input id="fp-filter" placeholder="Filtrar, ex.: limited t270" autocomplete="off" disabled>
      <select id="fp-model" disabled><option value="">Escolha a marca</option></select></label>
    <label class="f">Ano<select id="fp-year" disabled><option value="">Escolha o modelo</option></select></label>
    <p id="fp-msg" class="note" style="margin-bottom:12px"></p>
    <button class="btn primary block" id="fp-save" disabled>Usar este veículo</button>`);
  const d = $('#sheet');
  const brand = $('#fp-brand', d);
  const model = $('#fp-model', d);
  const filter = $('#fp-filter', d);
  const year = $('#fp-year', d);
  const msg = $('#fp-msg', d);
  const save = $('#fp-save', d);
  const opts = (list, pick) => list.map((x) => `<option value="${esc(x.code)}" ${x.code === pick ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const fail = (err) => { msg.textContent = err.message; };
  const cur = D.settings.fipe;
  let modelList = [];

  const loadYears = async () => {
    year.disabled = true; save.disabled = true;
    if (!model.value) return;
    year.innerHTML = '<option>Carregando…</option>';
    try {
      const ys = await fipe.years(brand.value, model.value);
      year.innerHTML = opts(ys, cur?.yearCode ?? ys.find((y) => y.name.startsWith('2023'))?.code);
      year.disabled = false; save.disabled = false;
    } catch (err) { fail(err); }
  };
  const drawModels = (pick) => {
    const q = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = modelList.filter((m) => q.every((w) => m.name.toLowerCase().includes(w)));
    model.innerHTML = `<option value="">${list.length} modelo${list.length === 1 ? '' : 's'}</option>${opts(list, pick)}`;
  };
  const loadModels = async (pick) => {
    model.disabled = true; filter.disabled = true; year.disabled = true; save.disabled = true;
    model.innerHTML = '<option>Carregando…</option>';
    try {
      modelList = await fipe.models(brand.value);
      model.disabled = false; filter.disabled = false;
      drawModels(pick);
      if (model.value) await loadYears();
    } catch (err) { fail(err); }
  };

  (async () => {
    try {
      const bs = await fipe.brands();
      const jeep = bs.find((b) => /jeep/i.test(b.name))?.code;
      brand.innerHTML = opts(bs, cur?.brandCode ?? jeep);
      await loadModels(cur?.modelCode);
      if (!cur) {
        // Sugere o modelo a partir do nome do veículo no cadastro: usa o máximo de
        // palavras que ainda encontra algum modelo e escolhe se sobrar um só.
        const brandName = bs.find((b) => b.code === brand.value)?.name.toLowerCase();
        let words = D.settings.name.toLowerCase().split(/\s+/).filter((w) => w && w !== brandName && !/^(19|20)\d\d$/.test(w));
        const match = () => modelList.filter((m) => words.every((w) => m.name.toLowerCase().includes(w)));
        while (words.length && !match().length) words = words.slice(0, -1);
        if (words.length) {
          filter.value = words.join(' ');
          drawModels();
          const only = [...model.options].filter((o) => o.value);
          if (only.length === 1) { model.value = only[0].value; await loadYears(); }
        }
      }
    } catch (err) { fail(err); }
  })();

  brand.addEventListener('change', () => { filter.value = ''; loadModels(); });
  filter.addEventListener('input', () => { drawModels(model.value); });
  model.addEventListener('change', loadYears);
  year.addEventListener('change', () => { save.disabled = !year.value; });
  save.addEventListener('click', async () => {
    save.disabled = true;
    msg.textContent = 'Consultando a Fipe…';
    try {
      const p = await fipe.price(brand.value, model.value, year.value);
      const base = { brandCode: brand.value, modelCode: model.value, yearCode: year.value, codeFipe: p.codeFipe, model: p.model, modelYear: p.modelYear, history: [] };
      const sameCar = cur && cur.codeFipe === p.codeFipe && cur.yearCode === year.value;
      const updated = await fipe.refresh(sameCar ? { ...cur, ...base, history: cur.history } : base);
      await db.saveSettings({ ...D.settings, fipe: updated });
      d.close();
      route = 'money';
      await refresh();
    } catch (err) { fail(err); save.disabled = false; }
  });
}

/** Atualiza o valor Fipe. silent: em segundo plano, sem avisos de erro. */
async function fipeUpdate({ silent } = {}) {
  const f = D?.settings?.fipe;
  if (!f) return;
  try {
    const updated = await fipe.refresh(f);
    await db.saveSettings({ ...D.settings, fipe: updated });
    D = await db.loadAll();
    if (!$('#sheet').open) render();
  } catch (err) {
    if (!silent) alert(err.message);
  }
}

function maybeFipeUpdate() {
  const f = D?.settings?.fipe;
  if (f && (!f.checkedAt || L.diffDays(f.checkedAt, L.todayISO()) >= FIPE_DAYS) && navigator.onLine !== false) fipeUpdate({ silent: true });
}

/* ---------- Popup de abertura ---------- */

const POPUP_GAP = 4 * 3600 * 1000;

function maybePopup() {
  if (!D?.settings || $('#sheet').open || $('#alerts').open) return;
  if (Date.now() - lastPopup < POPUP_GAP) return;
  const { items, bills, notes } = L.openingAlerts(D);
  if (!items.length && !bills.length && !notes.length) return;
  lastPopup = Date.now();
  const d = $('#alerts');
  d.innerHTML = `<h2 id="alerts-title">Atenção ao seu carro</h2>
    <p class="muted small" style="margin-bottom:8px">${L.fmtDate(L.todayISO())} · ${L.fmtKm(L.currentKm(D))}</p>
    ${items.map((e) => `<div class="alert">${badge(e.level)}<div class="title">${esc(e.item.name)}</div><div class="muted small">${esc(e.text)}</div></div>`).join('')}
    ${bills.map((b) => `<div class="alert">${badge(b.level)}<div class="title">${esc(b.expense.category)}${b.expense.note ? ` · ${esc(b.expense.note)}` : ''}</div><div class="muted small">${esc(b.text)}</div></div>`).join('')}
    ${notes.map((n) => `<div class="alert"><div class="small">${esc(n.text)}</div></div>`).join('')}
    <button class="btn primary block" data-act="closeAlerts">Entendi</button>`;
  d.showModal();
}

async function recallCheck() {
  const input = $('#sheet input[name=vin]');
  const vin = (input?.value ?? D.settings.vin ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (vin) navigator.clipboard?.writeText(vin).catch(() => {});
  await db.saveSettings({ ...D.settings, ...(vin.length === 17 ? { vin } : {}), lastRecallCheck: L.todayISO() });
  D = await db.loadAll();
}

/* ---------- Eventos ---------- */

const ACTIONS = {
  nav: ({ to }) => { route = to; render(); scrollTo(0, 0); },
  km: kmForm,
  odoList: odometerPanel,
  fipePicker,
  fipeUpdate: () => fipeUpdate(),
  recallCheck,
  moveWashes,
  fuelForm,
  expenseForm,
  serviceForm,
  customForm,
  item: itemPanel,
  nextRev: nextRevPanel,
  settings: settingsPanel,
  backup,
  year: ({ year }) => { moneyYear = Number(year); render(); },
  closeSheet: () => $('#sheet').close(),
  closeAlerts: () => $('#alerts').close(),
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (el) ACTIONS[el.dataset.act]?.({ ...el.dataset });
});

document.addEventListener('input', (ev) => {
  const k = ev.target.dataset?.calc;
  if (!k) return;
  calc[k] = ev.target.value;
  const out = $('#calc-out');
  if (out) out.innerHTML = calcResult();
});

document.addEventListener('submit', async (ev) => {
  if (ev.target.id !== 'setup-form') return;
  ev.preventDefault();
  const form = ev.target;
  const fd = new FormData(form);
  const km = L.parseKm(fd.get('km'));
  const n = L.parseKm(fd.get('n'));
  const revKm = L.parseKm(fd.get('revKm'));
  const date = fd.get('date');
  const showErr = (m) => { const b = $('#form-err', form); b.textContent = m; b.hidden = false; scrollTo(0, 0); };
  if (!km || !n || !revKm || !date) return showErr('Preencha todos os campos.');
  if (revKm > km) return showErr('A km da revisão não pode ser maior que a km atual.');
  await db.saveSettings({
    name: fd.get('name').trim(), plate: '',
    lastRev: { n, date, km: revKm },
    setupKm: km, setupDate: L.todayISO(),
    startDate: L.addMonths(date, -12 * n),
    severeOil: form.severe.checked,
    lastBackup: null,
  });
  await refresh();
  maybePopup();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { maybePopup(); maybeFipeUpdate(); }
});
bindCharts();

(async function start() {
  await refresh();
  maybePopup();
  maybeFipeUpdate();
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
