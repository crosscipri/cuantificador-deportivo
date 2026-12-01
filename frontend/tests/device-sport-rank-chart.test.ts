import {
  MIN_BOX, RANK_CHART, RANK_CHART_COMPACT, axisMin, featuredCaption, boxStats, buildRankChart, formatPct, jitter, quantile, rankSentence,
} from '../src/app/pages/device-detail/device-sport-rank-chart';
import type { SportCorrelationItem, SportCorrelationSummary } from '../src/app/models/sport-validation.model';

function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
let passed = 0;
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { console.error(`✗ ${name}`); throw e; } }
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

function item(id: string, r: number, perc: number | null, better: number, nOthers: number): SportCorrelationItem {
  return { device_id: id, name: id.toUpperCase(), sessions: 3, n: 5000, r,
    rank: { n_others: nOthers, worse: null, ties: 0, better, perc, better_pct: nOthers ? Math.round(1000 * better / nOthers) / 10 : null } };
}

// Valores reales de carrera (copia local review_test_cloud, 01/10).
const running = [
  item('fr170', 0.9961, 100, 0, 8), item('huawei', 0.9959, 87.5, 1, 8), item('cirqa', 0.9943, 75, 2, 8),
  item('air', 0.9936, 62.5, 3, 8), item('fr265', 0.9898, 50, 4, 8), item('watch9', 0.9887, 37.5, 5, 8),
  item('fr70', 0.9623, 25, 6, 8), item('ring', 0.7766, 12.5, 7, 8), item('realme', 0.4189, 0, 8, 8),
];
const summary: SportCorrelationSummary = {
  version: 'sport-correlation-summary-1', reference: 'Polar H10', metric: 'r',
  sport_labels: { running: 'Carrera', gym: 'Fuerza', cycling: 'Ciclismo' },
  sports: { running, cycling: [item('fr170', 0.98, null, 0, 0)], gym: [item('a', 0.9, 50, 1, 2), item('b', 0.8, 0, 2, 2), item('c', 0.95, 100, 0, 2)] },
};

test('cuantiles lineales y bigotes de 1,5 × RIC como matplotlib', () => {
  assert(close(quantile([1, 2, 3, 4], 0.25), 1.75), 'q1');
  assert(close(quantile([1, 2, 3, 4], 0.5), 2.5), 'median');
  const b = boxStats([0.1, 0.9, 0.91, 0.92, 0.93, 0.94])!;
  assert(close(b.lo, 0.9) && close(b.hi, 0.94), JSON.stringify(b));  // 0,1 es atípico: el bigote no llega
  assert(boxStats([]) === null, 'empty');
});

test('jitter estable y acotado; eje desde 0 salvo r negativas', () => {
  assert(jitter('abc') === jitter('abc'), 'stable');
  for (const id of ['a', 'b', '65f0c1', 'zzzz']) assert(jitter(id) >= -1 && jitter(id) <= 1, id);
  assert(axisMin([0.4, 0.9]) === 0 && axisMin([-0.12, 0.9]) === -0.2, 'axis');
});

test('el dispositivo abierto queda fuera de la distribución y en rojo con su Perc', () => {
  const chart = buildRankChart(summary, 'fr70', 'Garmin Forerunner 70')!;
  const col = chart.columns.find(c => c.sport === 'running')!;
  assert(col.others.length === 8 && !col.others.some(p => p.deviceId === 'fr70'), 'others');
  assert(col.featured!.r === 0.9623 && col.featured!.perc === 25 && col.featured!.betterPct === 75, 'featured');
  assert(col.box !== null && col.box.median > 0.99, 'box from others');
  assert(chart.deviceName === 'Garmin Forerunner 70' && chart.hasFeatured, 'name');
  assert(rankSentence(col) === 'Carrera: el 75 % de los dispositivos obtiene mejores resultados (6 de 8).', rankSentence(col));
  const y = (r: number) => RANK_CHART.bottom - r * (RANK_CHART.bottom - RANK_CHART.top);
  assert(close(col.featured!.y, y(0.9623)), 'y scale');
});

test('sin dato del dispositivo en un deporte: sin marca roja ni números inventados', () => {
  const chart = buildRankChart(summary, 'fr70')!;
  const gym = chart.columns.find(c => c.sport === 'gym')!;
  assert(gym.featured === null && gym.others.length === 3, 'gym');
  assert(rankSentence(gym) === 'Fuerza: sin dato de este dispositivo.', rankSentence(gym));
  assert(chart.deviceName === 'FR70', 'name from data when page name missing');
});

test('pocos dispositivos: sin caja; único dispositivo: sin percentil', () => {
  const chart = buildRankChart(summary, 'a')!;
  const gym = chart.columns.find(c => c.sport === 'gym')!;
  assert(gym.others.length === 2 && gym.others.length < MIN_BOX && gym.box === null, 'no box');
  const solo = buildRankChart(summary, 'fr170')!.columns.find(c => c.sport === 'cycling')!;
  assert(solo.featured!.perc === null && solo.others.length === 0, 'solo');
  assert(rankSentence(solo) === 'Ciclismo: r 0.98; no hay otros dispositivos con datos.', rankSentence(solo));
});

test('orden de deportes de la ficha y formato', () => {
  const chart = buildRankChart(summary, 'x')!;
  assert(chart.columns.map(c => c.sport).join() === 'running,cycling,gym', 'order');
  assert(!chart.hasFeatured, 'device not in data');
  assert(formatPct(27.3) === '27 %', formatPct(27.3));
  assert(buildRankChart(null, 'x') === null, 'null summary');
});


test('texto rojo bajo cada deporte y geometría de móvil', () => {
  const chart = buildRankChart(summary, 'fr70', '', RANK_CHART_COMPACT)!;
  const col = chart.columns[0];
  assert(featuredCaption(col.featured!) === 'r 0.96 · Perc 25 %', featuredCaption(col.featured!));
  assert(chart.geom === RANK_CHART_COMPACT && col.x1 <= RANK_CHART_COMPACT.right, 'compact geom');
  const solo = buildRankChart(summary, 'fr170')!.columns[1];
  assert(featuredCaption(solo.featured!) === 'r 0.98', 'no perc');
});

console.log(`device-sport-rank-chart: ${passed} tests OK`);
