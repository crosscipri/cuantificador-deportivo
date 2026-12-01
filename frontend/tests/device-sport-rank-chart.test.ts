import {
  MIN_BOX, RANK_CHART, RANK_CHART_COMPACT, axisMin, boxStats, buildRankChart, formatPct, formatR, formatTick, jitter,
  quantile, rankPhrase, rankSentence,
} from '../src/app/pages/device-detail/device-sport-rank-chart';
import type { SportCorrelationItem, SportCorrelationSummary } from '../src/app/models/sport-validation.model';

function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
let passed = 0;
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { console.error(`✗ ${name}`); throw e; } }
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
const eq = (a: unknown, b: unknown) => assert(a === b, `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

function item(id: string, r: number, name = id.toUpperCase()): SportCorrelationItem {
  return { device_id: id, name, sessions: 3, n: 5000, r,
    rank: { n_others: 0, worse: null, ties: null, better: null, perc: null, better_pct: null } };
}

// Valores reales (copia local review_test_cloud, 01/10).
const running = [
  item('fr170', 0.9961), item('huawei', 0.9959), item('cirqa', 0.9943), item('air', 0.9936), item('fr265', 0.9898),
  item('watch9', 0.9887), item('fr70', 0.9623, 'Garmin Forerunner 70'), item('ring', 0.7766, 'Ultrahuman Ring Air'), item('realme', 0.4189),
];
const cycling = [
  item('watch9', 0.9892), item('fr170', 0.9858), item('fr70', 0.9829, 'Garmin Forerunner 70'), item('huawei', 0.9804), item('air', 0.9762),
  item('cirqa', 0.9735), item('fr265', 0.9536), item('ring', 0.6185), item('realme', 0.0462),
];
const gym = [
  item('huawei', 0.961), item('fr70', 0.8724, 'Garmin Forerunner 70'), item('fr170', 0.8451), item('fr265', 0.8403), item('watch9', 0.8343),
  item('air', 0.8239), item('cirqa', 0.8214), item('realme', 0.5012), item('ring', 0.3797),
];
const summary: SportCorrelationSummary = {
  version: 'sport-correlation-summary-1', reference: 'Polar H10', metric: 'r',
  sport_labels: { running: 'Carrera', gym: 'Fuerza', cycling: 'Ciclismo' },
  sports: { running, cycling, gym },
};
const phrases = (id: string) => buildRankChart(summary, id)!.columns.map(c => c.featured!.phrase.text);

test('cuantiles lineales y bigotes de 1,5 × RIC como matplotlib', () => {
  assert(close(quantile([1, 2, 3, 4], 0.25), 1.75), 'q1');
  assert(close(quantile([1, 2, 3, 4], 0.5), 2.5), 'median');
  const b = boxStats([0.1, 0.9, 0.91, 0.92, 0.93, 0.94])!;
  assert(close(b.lo, 0.9) && close(b.hi, 0.94), JSON.stringify(b));
  assert(boxStats([]) === null, 'empty');
});

test('jitter estable y acotado; eje desde 0 salvo r negativas', () => {
  assert(jitter('abc') === jitter('abc'), 'stable');
  for (const id of ['a', 'b', '65f0c1', 'zzzz']) assert(jitter(id) >= -1 && jitter(id) <= 1, id);
  assert(axisMin([0.4, 0.9]) === 0 && axisMin([-0.12, 0.9]) === -0.2, 'axis');
});

test('formato con coma: r a 2 decimales (3 si saldría 1,00), % con el medio punto', () => {
  eq(formatR(0.9623), '0,96'); eq(formatR(0.0462), '0,05'); eq(formatR(0.9959), '0,996'); eq(formatR(1), '1,00');
  eq(formatPct(25), '25 %'); eq(formatPct(87.5), '87,5 %'); eq(formatPct(100 * 5 / 8), '62,5 %'); eq(formatPct(100 / 3), '33,3 %');
  eq(formatTick(0.9), '0,90'); eq(formatTick(1), '1,00');
});

test('una sola frase en porcentaje, con 100 % y 0 % en palabras', () => {
  eq(rankPhrase(2, 8).text, 'mejor que el 25 % de los demás');
  eq(rankPhrase(7, 8).line1, 'Mejor que el 87,5 %'); eq(rankPhrase(7, 8).line2, 'de los demás');
  eq(rankPhrase(8, 8).text, 'mejor que todos los demás');
  eq(rankPhrase(0, 8).text, 'por detrás de todos los demás');
  eq(rankPhrase(0, 8).line1 + ' ' + rankPhrase(0, 8).line2, 'Por detrás de todos los demás');
  eq(rankPhrase(7, 8).short.join(' / '), 'Mejor que el / 87,5 % / de los demás');
  eq(rankPhrase(0, 8).short.join(' '), 'Por detrás de todos los demás');
  eq(rankPhrase(8, 8).short.join(' '), 'Mejor que todos los demás');
});

test('Forerunner 70: 25 %, 75 %, 87,5 % (2/8, 6/8, 7/8)', () => {
  const chart = buildRankChart(summary, 'fr70', 'Garmin Forerunner 70')!;
  const [run, cyc, str] = chart.columns;
  eq(run.featured!.worse, 2); eq(cyc.featured!.worse, 6); eq(str.featured!.worse, 7);
  assert(run.others.length === 8 && !run.others.some(p => p.deviceId === 'fr70'), 'others exclude self');
  eq(phrases('fr70').join(' | '), 'mejor que el 25 % de los demás | mejor que el 75 % de los demás | mejor que el 87,5 % de los demás');
  eq(rankSentence(run), 'su parecido con la Polar H10 es 0,96, mejor que el 25 % de los demás que hemos medido.');
  const y = (r: number) => RANK_CHART.bottom - r * (RANK_CHART.bottom - RANK_CHART.top);
  assert(close(run.featured!.y, y(0.9623)), 'y scale');
  eq(run.featured!.valueX, run.x1 - 8);
  assert(run.box !== null && run.box.median > 0.99, 'box from others');
});

test('Huawei y Realme: 87,5 / 62,5 / todos; detrás de todos / 12,5', () => {
  eq(phrases('huawei').join(' | '), 'mejor que el 87,5 % de los demás | mejor que el 62,5 % de los demás | mejor que todos los demás');
  eq(phrases('realme').join(' | '), 'por detrás de todos los demás | por detrás de todos los demás | mejor que el 12,5 % de los demás');
});

test('burbuja con nombre, deporte y parecido', () => {
  const ring = buildRankChart(summary, 'fr70')!.columns[0].others.find(p => p.deviceId === 'ring')!;
  eq(ring.title, 'Ultrahuman Ring Air · Carrera · parecido 0,78');
});

test('sin dato del dispositivo: sin marca roja, sin leyenda roja y sin números inventados', () => {
  const chart = buildRankChart(summary, 'edge', 'Fitbit Edge')!;
  assert(!chart.hasFeatured && chart.columns.every(c => c.featured === null && c.others.length === 9), 'edge');
  eq(rankSentence(chart.columns[2]), 'todavía no lo hemos medido en fuerza.');
});

test('pocos dispositivos: sin caja; único dispositivo: sin porcentaje', () => {
  const tiny: SportCorrelationSummary = { ...summary, sports: { running: [item('a', 0.9), item('b', 0.8)], cycling: [item('a', 0.98)], gym: [] } };
  const chart = buildRankChart(tiny, 'b')!;
  assert(chart.columns[0].others.length < MIN_BOX && chart.columns[0].box === null, 'no box');
  eq(chart.columns[0].featured!.phrase.text, 'por detrás de todos los demás');
  const solo = buildRankChart(tiny, 'a')!.columns[1].featured!;
  assert(solo.betterThanPct === null && solo.nOthers === 0, 'solo');
  eq(solo.phrase.text, 'todavía no hemos medido otros dispositivos en este deporte');
});

test('orden de deportes, geometría de móvil y ticks con coma', () => {
  const chart = buildRankChart(summary, 'x', '', RANK_CHART_COMPACT)!;
  eq(chart.columns.map(c => c.sport).join(), 'running,cycling,gym');
  assert(chart.geom === RANK_CHART_COMPACT && chart.columns[2].x1 <= RANK_CHART_COMPACT.right + 1e-9, 'compact');
  eq(chart.yTicks[0].label, '0,00'); eq(chart.yTicks[chart.yTicks.length - 1].label, '1,00');
  assert(buildRankChart(null, 'x') === null, 'null summary');
});

console.log(`device-sport-rank-chart: ${passed} tests OK`);
