// Consulta à Tabela Fipe pela API pública da Parallelum (fipe.parallelum.com.br).
// Sem token: 500 a 1.000 consultas por dia, e o histórico gratuito traz os últimos 3 meses.
// O app guarda cada mês consultado, então o histórico cresce com o tempo.
const BASE = 'https://fipe.parallelum.com.br/api/v2/cars';

async function get(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(`${BASE}${path}`, { signal: ctrl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new Error(body.error || `Erro ${res.status} na consulta da Fipe.`);
    return body;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('A consulta da Fipe demorou demais. Tente de novo.');
    if (err instanceof TypeError) throw new Error('Sem conexão com a Fipe agora.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const brands = () => get('/brands');
export const models = (brand) => get(`/brands/${brand}/models`);
export const years = (brand, model) => get(`/brands/${brand}/models/${model}/years`);
export const price = (brand, model, year) => get(`/brands/${brand}/models/${model}/years/${year}`);
const history = (codeFipe, year) => get(`/${codeFipe}/years/${year}/history`);

/** "R$ 125.534,00" -> 125534 */
export const parsePrice = (s) => Number(String(s).replace(/[^\d,]/g, '').replace(',', '.'));

/**
 * Atualiza os dados guardados do veículo escolhido: meses do histórico e o
 * valor do mesmo modelo um ano mais velho, usado para estimar a depreciação.
 */
export async function refresh(fipe) {
  const out = { ...fipe, history: [...(fipe.history ?? [])] };
  const h = await history(fipe.codeFipe, fipe.yearCode);
  const byRef = new Map(out.history.map((x) => [x.ref, x]));
  for (const p of h.priceHistory ?? []) byRef.set(Number(p.reference), { ref: Number(p.reference), month: p.month, value: parsePrice(p.price) });
  out.history = [...byRef.values()].sort((a, b) => a.ref - b.ref);

  const [y, fuel] = String(fipe.yearCode).split('-');
  try {
    const older = await price(fipe.brandCode, fipe.modelCode, `${Number(y) - 1}-${fuel}`);
    out.olderYear = { modelYear: older.modelYear, value: parsePrice(older.price), month: older.referenceMonth };
  } catch {
    out.olderYear = null; // modelo não existia no ano anterior
  }
  const d = new Date();
  out.checkedAt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // data local
  return out;
}
