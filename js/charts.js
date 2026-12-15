// Gráficos em SVG desenhados à mão: funcionam offline e seguem o tema claro/escuro.
// Cores das séries vêm de --s1, --s2 e --s3 no CSS (paleta validada para daltonismo).
// Tocar numa marca mostra o valor na linha abaixo do gráfico (data-tip).
const W = 340;
const PAD = { l: 42, r: 10, t: 10, b: 24 };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

function frame(h, ticks, y, fmt) {
  return ticks.map((t) => `<line class="grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(t)}" y2="${y(t)}"/>
    <text class="axis" x="${PAD.l - 6}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('');
}

function wrap(h, body, legend, label, hint = 'Toque num ponto para ver o valor.') {
  const leg = legend?.length > 1
    ? `<div class="legend">${legend.map((s) => `<span><i style="background:var(${s.color})"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<figure class="chart">${leg}
    <svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>
    <figcaption class="readout" aria-live="polite">${hint}</figcaption></figure>`;
}

/**
 * Linhas com pontos. series: [{ name, color: '--s1', points: [{ x, y, tip }] }].
 * x é numérico (índice ou dia); xTicks: [{ x, label }].
 */
export function lineChart({ series, xTicks = [], yFmt = String, height = 170, label = 'Gráfico', zeroBase = false }) {
  const all = series.flatMap((s) => s.points);
  if (!all.length) return '';
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const ticks = niceTicks(zeroBase ? 0 : Math.min(...ys), Math.max(...ys));
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const x = (v) => (x1 === x0 ? (PAD.l + W - PAD.r) / 2 : PAD.l + 8 + ((v - x0) / (x1 - x0)) * (W - PAD.l - PAD.r - 16));
  const y = (v) => PAD.t + (1 - (v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * (height - PAD.t - PAD.b);
  const body = frame(height, ticks, y, yFmt)
    + `<line class="base" x1="${PAD.l}" x2="${W - PAD.r}" y1="${height - PAD.b}" y2="${height - PAD.b}"/>`
    + xTicks.map((t) => `<text class="axis" x="${x(t.x)}" y="${height - 6}" text-anchor="middle">${esc(t.label)}</text>`).join('')
    + series.map((s) => {
      const pts = [...s.points].sort((a, b) => a.x - b.x);
      const line = pts.length > 1 ? `<polyline class="ln" style="stroke:var(${s.color})" points="${pts.map((p) => `${x(p.x)},${y(p.y)}`).join(' ')}"/>` : '';
      const dots = pts.map((p) => `<circle class="dot" style="fill:var(${s.color})" cx="${x(p.x)}" cy="${y(p.y)}" r="4.5"/>
        <circle class="hit" data-tip="${esc(p.tip)}" cx="${x(p.x)}" cy="${y(p.y)}" r="14"/>`).join('');
      return line + dots;
    }).join('');
  return wrap(height, body, series, label);
}

/**
 * Barras empilhadas. groups: [{ label, tip, parts: [{ value, color }] }];
 * legend: [{ name, color }].
 */
export function stackedBars({ groups, legend, yFmt = String, height = 180, label = 'Gráfico' }) {
  const totals = groups.map((g) => g.parts.reduce((s, p) => s + p.value, 0));
  const max = Math.max(...totals);
  if (!max) return '';
  const ticks = niceTicks(0, max);
  const top = ticks[ticks.length - 1];
  const y = (v) => PAD.t + (1 - v / top) * (height - PAD.t - PAD.b);
  const slot = (W - PAD.l - PAD.r) / groups.length;
  const bw = Math.max(6, Math.min(18, slot - 6));
  const body = frame(height, ticks, y, yFmt)
    + groups.map((g, i) => {
      const cx = PAD.l + slot * i + slot / 2;
      let acc = 0;
      const segs = g.parts.filter((p) => p.value > 0).map((p, k, arr) => {
        const y1 = y(acc + p.value);
        const y0 = y(acc);
        acc += p.value;
        // 2px de espaço entre segmentos; ponta arredondada só no topo da pilha.
        const last = k === arr.length - 1;
        const t = Math.min(y0 - 1, y1 + (last ? 0 : 2));
        const r = last ? Math.min(4, (y0 - t) / 2, bw / 2) : 0;
        const L = cx - bw / 2;
        const R = cx + bw / 2;
        return `<path style="fill:var(${p.color})" d="M${L},${y0} V${t + r} Q${L},${t} ${L + r},${t} H${R - r} Q${R},${t} ${R},${t + r} V${y0} Z"/>`;
      }).join('');
      return `${segs}<text class="axis" x="${cx}" y="${height - 6}" text-anchor="middle">${esc(g.label)}</text>
        <rect class="hit" data-tip="${esc(g.tip)}" x="${cx - slot / 2}" y="${PAD.t}" width="${slot}" height="${height - PAD.t - PAD.b}"/>`;
    }).join('')
    + `<line class="base" x1="${PAD.l}" x2="${W - PAD.r}" y1="${height - PAD.b}" y2="${height - PAD.b}"/>`;
  return wrap(height, body, legend, label, 'Toque numa barra para ver o mês.');
}

/** Liga o toque nas marcas à linha de leitura do gráfico. */
export function bindCharts(root = document) {
  root.addEventListener('click', (ev) => {
    const hit = ev.target.closest?.('.chart [data-tip]');
    if (!hit) return;
    const fig = hit.closest('.chart');
    fig.querySelectorAll('.on').forEach((n) => n.classList.remove('on'));
    hit.classList.add('on');
    fig.querySelector('.readout').textContent = hit.dataset.tip;
  });
}
