import { RANK_CHART, RANK_CHART_COMPACT, columnSentence, formatPct } from '../src/app/pages/device-detail/device-sport-rank-chart';
import { buildScoreRankChart, formatScore, scoreAxisMin } from '../src/app/pages/device-detail/device-score-rank-chart';
import type { DeviceRankScores, ScoreRankItem } from '../src/app/models/device-rank-scores.model';

function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
let passed = 0;
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { console.error(`✗ ${name}`); throw e; } }
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
const eq = (a: unknown, b: unknown) => assert(a === b, `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

function item(id: string, score: number, name = id.toUpperCase()): ScoreRankItem {
  return { device_id: id, name, score, rank: { n_others: 0, worse: null, ties: null, better: null, perc: null, better_pct: null } };
}

// Puntuaciones reales de la comparativa general (copia local review_test_cloud, 01/10).
const data: DeviceRankScores = {
  version: 'device-rank-scores-1', scale: [0, 100],
  labels: { hrv: 'HRV', hr: 'FC en reposo', gps: 'GPS' },
  columns: {
    hrv: [item('air', 95.9, 'Fitbit Air'), item('fr70', 85.0), item('cirqa', 84.8), item('huawei', 83.6), item('fr170', 79.1), item('ring', 45.7)],
    hr: [item('huawei', 97.1), item('air', 96.2, 'Fitbit Air'), item('fr170', 94.8), item('cirqa', 90.0), item('fr70', 88.4), item('ring', 68.3)],
    gps: [item('fr70', 98.4), item('fr170', 97.1), item('huawei', 90.9), item('fr265', 88.8), item('realme', 72.0), item('watch9', 71.8)],
  },
};
const cols = (id: string) => buildScoreRankChart(data, id)!.columns;
const pcts = (id: string) => cols(id).map(c => c.featured ? formatPct(c.featured.topPct!) : 'sin datos').join(' | ');
const ranks = (id: string) => cols(id).map(c => c.featured ? `${c.featured.better + c.featured.ties + 1}/${c.featured.nOthers + 1}` : '-').join(' ');

test('puntuación con un decimal y coma; eje 0–100 cada 20', () => {
  eq(formatScore(85), '85,0'); eq(formatScore(98.4), '98,4'); eq(formatScore(72), '72,0');
  const chart = buildScoreRankChart(data, 'fr70')!;
  eq(chart.yTicks.map(t => t.label).join(' '), '0 20 40 60 80 100');
  eq(chart.yMin, 0); eq(scoreAxisMin([-12, 50]), -20);
  const y = (v: number) => RANK_CHART.bottom - v / 100 * (RANK_CHART.bottom - RANK_CHART.top);
  assert(close(chart.columns[2].featured!.y, y(98.4)), 'y scale');
});

test('Forerunner 70: HRV 85,0 · 33,3 %, FC 88,4 · 83,3 %, GPS 98,4 · 16,7 %', () => {
  eq(pcts('fr70'), '33,3 % | 83,3 % | 16,7 %'); eq(ranks('fr70'), '2/6 5/6 1/6');
  const chart = buildScoreRankChart(data, 'fr70')!;
  const [hrv, hr, gps] = chart.columns;
  eq(hrv.featured!.valueText, '85,0'); eq(hrv.featured!.greyText, 'HRV 85,0');
  eq(hr.featured!.greyText, 'FC 88,4'); eq(gps.featured!.greyText, 'GPS 98,4');
  eq(hrv.featured!.phrase.text, 'está en el 33,3 % más preciso de los que hemos medido');
  eq(gps.featured!.phrase.short.join(' / '), 'Está en el / 16,7 % / más preciso / de los que / hemos medido');
  eq(columnSentence(chart, hrv), 'su puntuación en nuestra comparativa general es 85,0; 1 de 5 lo mide mejor; a 10,9 del más preciso; está en el 33,3 % más preciso de los que hemos medido.');
  eq(hrv.featured!.countLine!.line, '1 de 5 lo mide mejor'); eq(hrv.featured!.gapLine!.line, 'HRV 85,0 · a 10,9 del más preciso');
  eq(hr.featured!.countLine!.line, '4 de 5 lo miden mejor'); eq(hr.featured!.gapLine!.line, 'FC 88,4 · a 8,7 del más preciso');
  eq(gps.featured!.countLine!.line, 'Ninguno de los 5 lo mide mejor'); eq(gps.featured!.gapLine!.line, 'GPS 98,4 · es el más preciso');
  eq(columnSentence(chart, gps), 'su puntuación en nuestra comparativa general es 98,4; ninguno de los 5 lo mide mejor; es el más preciso; está en el 16,7 % más preciso de los que hemos medido.');
  assert(hrv.others.length === 5 && !hrv.others.some(p => p.deviceId === 'fr70'), 'others');
  assert(hrv.box !== null, 'box');
});

test('Huawei 66,7 / 16,7 / 50; Fitbit Air sin GPS; Realme solo GPS', () => {
  eq(pcts('huawei'), '66,7 % | 16,7 % | 50 %'); eq(ranks('huawei'), '4/6 1/6 3/6');
  eq(pcts('air'), '16,7 % | 33,3 % | sin datos');
  eq(pcts('realme'), 'sin datos | sin datos | 83,3 %');
  const realme = buildScoreRankChart(data, 'realme')!;
  assert(realme.hasFeatured, 'realme has gps');
  eq(columnSentence(realme, realme.columns[0]), 'todavía no lo hemos medido en HRV.');
  eq(realme.columns[2].featured!.countLine!.line, '4 de 5 lo miden mejor'); eq(realme.columns[2].featured!.gapLine!.line, 'GPS 72,0 · a 26,4 del más preciso');
  eq(columnSentence(realme, realme.columns[1]), 'todavía no lo hemos medido en FC en reposo.');
  eq(realme.columns[0].others.length, 6);
  const air = buildScoreRankChart(data, 'air')!;
  eq(columnSentence(air, air.columns[2]), 'todavía no lo hemos medido en GPS.');
  eq(air.columns[0].featured!.gapLine!.line, 'HRV 95,9 · es el más preciso');
});

test('sin ninguna puntuación: sin marca roja; burbuja «nombre · columna · valor»', () => {
  const edge = buildScoreRankChart(data, 'edge', 'Fitbit Edge')!;
  assert(!edge.hasFeatured && edge.columns.every(c => c.featured === null), 'edge');
  const air = cols('fr70')[0].others.find(p => p.deviceId === 'air')!;
  eq(air.title, 'Fitbit Air · HRV · 95,9');
  assert(buildScoreRankChart(null, 'x') === null, 'null');
});

test('único dispositivo y empates; textos del eje y móvil', () => {
  const tiny: DeviceRankScores = { ...data, columns: { hrv: [item('a', 80)], hr: [item('a', 90), item('b', 90), item('c', 95)], gps: [] } };
  const [hrv, hr, gps] = buildScoreRankChart(tiny, 'a', 'A', RANK_CHART_COMPACT)!.columns;
  eq(hrv.featured!.topPct, null); eq(hrv.featured!.phrase.short.join(' / '), 'Aún sin otros / con los que / comparar');
  eq(hr.featured!.phrase.text, 'está en el 100 % más preciso de los que hemos medido');
  assert(gps.featured === null && gps.others.length === 0, 'gps empty');
  const chart = buildScoreRankChart(data, 'fr70')!;
  eq(chart.axisLabel, 'Puntuación de la comparativa general (0–100)');
  eq(chart.axisGloss, '100 = lo más preciso · 0 = lo menos preciso');
  eq(chart.axisLabelCompact, 'Puntuación (0–100)');
});

console.log(`device-score-rank-chart: ${passed} tests OK`);
