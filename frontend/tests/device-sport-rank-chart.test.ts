import {
  MIN_BOX, RANK_CHART, RANK_CHART_COMPACT, axisMin, boxStats, buildRankChart, formatCcc, formatPct, formatTick, jitter,
  quantile, rankPhrase, rankSentence, topPct, countLine, gapLine,
} from '../src/app/pages/device-detail/device-sport-rank-chart';
import type { SportCorrelationItem, SportCorrelationSummary } from '../src/app/models/sport-validation.model';

function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
let passed = 0;
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { console.error(`✗ ${name}`); throw e; } }
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
const eq = (a: unknown, b: unknown) => assert(a === b, `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

function item(id: string, ccc: number, name = id.toUpperCase()): SportCorrelationItem {
  return { device_id: id, name, sessions: 3, ccc,
    rank: { n_others: 0, worse: null, ties: null, better: null, perc: null, better_pct: null } };
}

// CCC media por sesión reales (= ccc_global de /api/overview/data; copia local review_test_cloud, 01/10).
const running = [
  item('huawei', 0.9952), item('fr170', 0.9928), item('cirqa', 0.9927), item('biceps', 0.9921, 'FitBit Air Biceps'), item('air', 0.9901),
  item('fr265', 0.9826), item('watch9', 0.9821), item('fr70', 0.9342, 'Garmin Forerunner 70'), item('ring', 0.6662, 'Ultrahuman Ring Air'),
  item('realme', 0.5014),
];
const cycling = [
  item('watch9', 0.9873), item('fr170', 0.9852), item('cirqa', 0.9777), item('fr70', 0.9776, 'Garmin Forerunner 70'), item('air', 0.9691),
  item('huawei', 0.9685), item('fr265', 0.9579), item('ring', 0.5059), item('realme', 0.0241),
];
const gym = [
  item('huawei', 0.947), item('biceps', 0.8966, 'FitBit Air Biceps'), item('fr70', 0.8344, 'Garmin Forerunner 70'), item('fr170', 0.8028),
  item('cirqa', 0.7996), item('fr265', 0.7804), item('air', 0.768), item('watch9', 0.677), item('realme', 0.4243), item('ring', 0.3692),
];
const summary: SportCorrelationSummary = {
  version: 'sport-correlation-summary-2', reference: 'Polar H10', metric: 'ccc',
  sport_labels: { running: 'Carrera', gym: 'Fuerza', cycling: 'Ciclismo' },
  sports: { running, cycling, gym },
};
const cols = (id: string) => buildRankChart(summary, id)!.columns;
const pcts = (id: string) => cols(id).map(c => c.featured!.topPct === null ? 'null' : formatPct(c.featured!.topPct));
const phrases = (id: string) => cols(id).map(c => c.featured!.phrase.text);

test('cuantiles lineales y bigotes de 1,5 × RIC como matplotlib', () => {
  assert(close(quantile([1, 2, 3, 4], 0.25), 1.75), 'q1');
  assert(close(quantile([1, 2, 3, 4], 0.5), 2.5), 'median');
  const b = boxStats([0.1, 0.9, 0.91, 0.92, 0.93, 0.94])!;
  assert(close(b.lo, 0.9) && close(b.hi, 0.94), JSON.stringify(b));
  assert(boxStats([]) === null, 'empty');
});

test('jitter estable y acotado; eje desde 0 salvo valores negativos', () => {
  assert(jitter('abc') === jitter('abc'), 'stable');
  for (const id of ['a', 'b', '65f0c1', 'zzzz']) assert(jitter(id) >= -1 && jitter(id) <= 1, id);
  assert(axisMin([0.4, 0.9]) === 0 && axisMin([-0.12, 0.9]) === -0.2, 'axis');
});

test('formato con coma: CCC siempre a 3 decimales, % con el medio punto', () => {
  eq(formatCcc(0.9342), '0,934'); eq(formatCcc(0.959), '0,959'); eq(formatCcc(0.9952), '0,995'); eq(formatCcc(0.0241), '0,024');
  eq(formatCcc(0.9), '0,900'); eq(formatCcc(1), '1,000');
  eq(formatPct(25), '25 %'); eq(formatPct(87.5), '87,5 %'); eq(formatPct(700 / 9), '77,8 %'); eq(formatPct(100 / 3), '33,3 %');
  eq(formatTick(0.9), '0,90'); eq(formatTick(1), '1,00');
});

test('rankPhrase: «Está en el X % más preciso», también primero y último; % entero sin decimales', () => {
  const c = (better: number, nOthers: number, ties = 0) => rankPhrase({ better, ties, worse: nOthers - better - ties, nOthers });
  eq(c(7, 9).text, 'está en el 80 % más preciso de los que hemos medido');
  eq(c(7, 9).line1 + ' / ' + c(7, 9).line2, 'Está en el 80 % más preciso / de los que hemos medido');
  eq(c(7, 9).short.join(' / '), 'Está en el / 80 % / más preciso / de los que / hemos medido');
  eq(c(0, 9).text, 'está en el 10 % más preciso de los que hemos medido');
  eq(c(9, 9).text, 'está en el 100 % más preciso de los que hemos medido');
  eq(c(3, 8).text, 'está en el 44,4 % más preciso de los que hemos medido');
  eq(c(0, 0).short.join(' / '), 'Aún sin otros / con los que / comparar');
  // Empates: entran en la misma franja todos los que tienen CCC mayor o igual.
  eq(topPct({ better: 1, ties: 1, worse: 1, nOthers: 3 }), 75);
  assert(topPct({ better: 0, ties: 0, worse: 0, nOthers: 0 }) === null, 'solo');
});

test('Forerunner 70 sobre CCC: 0,934 y 80 / 44,4 / 30 (Biceps incluida)', () => {
  const [run, cyc, str] = cols('fr70');
  eq(run.featured!.nOthers, 9); eq(cyc.featured!.nOthers, 8); eq(str.featured!.nOthers, 9);
  eq(run.featured!.better, 7); eq(cyc.featured!.better, 3); eq(str.featured!.better, 2);
  eq(pcts('fr70').join(' | '), '80 % | 44,4 % | 30 %');
  assert(!run.others.some(p => p.deviceId === 'fr70') && run.others.some(p => p.name === 'FitBit Air Biceps'), 'others');
  eq(formatCcc(run.featured!.value), '0,934');
  eq(run.featured!.valueText, '0,934'); eq(run.featured!.greyText, 'CCC 0,934');
  const chart = buildRankChart(summary, 'fr70', 'Garmin Forerunner 70')!;
  eq(chart.axisLabel, 'CCC de Lin con la Polar H10 (media por sesión)'); eq(chart.axisLabelCompact, 'CCC de Lin (media por sesión)');
  eq(chart.axisGloss, '1 = igual que la banda · 0 = no se parece');
  eq(chart.sentencePrefix, 'su concordancia con la Polar H10 (CCC de Lin, media por sesión) es');
  eq(chart.columns[0].noDataText, 'todavía no lo hemos medido en carrera.');
  eq(rankSentence(run), 'su concordancia con la Polar H10 (CCC de Lin, media por sesión) es 0,934; 7 de 9 lo miden mejor; a 0,061 del más preciso; está en el 80 % más preciso de los que hemos medido.');
  eq(run.featured!.countLine!.line, '7 de 9 lo miden mejor'); eq(run.featured!.gapLine!.line, 'CCC 0,934 · a 0,061 del más preciso');
  eq(run.featured!.gapLine!.short.join(' / '), 'CCC 0,934 / a 0,061 del / más preciso'); eq(run.featured!.countLine!.short.join(' / '), '7 de 9 / lo miden mejor');
  const y = (v: number) => RANK_CHART.bottom - v * (RANK_CHART.bottom - RANK_CHART.top);
  assert(close(run.featured!.y, y(0.9342)), 'y scale');
  eq(run.featured!.valueX, run.x1 - 8);
  assert(run.box !== null && run.box.median > 0.98, 'box from others');
});

test('Huawei 10 / 66,7 / 10 y Realme 100 / 100 / 90', () => {
  eq(pcts('huawei').join(' | '), '10 % | 66,7 % | 10 %');
  eq(pcts('realme').join(' | '), '100 % | 100 % | 90 %');
  eq(phrases('realme')[0], 'está en el 100 % más preciso de los que hemos medido');
  eq(rankSentence(cols('huawei')[0]), 'su concordancia con la Polar H10 (CCC de Lin, media por sesión) es 0,995; ninguno de los 9 lo mide mejor; es el más preciso; está en el 10 % más preciso de los que hemos medido.');
  const hw = cols('huawei')[0].featured!;
  eq(hw.countLine!.line, 'Ninguno de los 9 lo mide mejor'); eq(hw.gapLine!.line, 'CCC 0,995 · es el más preciso'); eq(hw.gap, 0);
  eq(hw.countLine!.short.join(' / '), 'Ninguno / de los 9 / lo mide mejor'); eq(hw.gapLine!.short.join(' / '), 'CCC 0,995 / es el / más preciso');
});

test('burbuja con nombre, deporte y CCC a 3 decimales', () => {
  const ring = cols('fr70')[0].others.find(p => p.deviceId === 'ring')!;
  eq(ring.title, 'Ultrahuman Ring Air · Carrera · CCC 0,666');
});

test('sin dato del dispositivo: sin marca roja ni números inventados', () => {
  const chart = buildRankChart(summary, 'edge', 'Fitbit Edge')!;
  assert(!chart.hasFeatured && chart.columns.every(c => c.featured === null), 'edge');
  eq(chart.columns.map(c => c.others.length).join(), '10,9,10');
  eq(rankSentence(chart.columns[2]), 'todavía no lo hemos medido en fuerza.');
});

test('pocos dispositivos: sin caja; único dispositivo: sin porcentaje; empates cuentan en la franja', () => {
  const tiny: SportCorrelationSummary = { ...summary, sports: { running: [item('a', 0.9), item('b', 0.8)], cycling: [item('a', 0.98)], gym: [item('a', 0.9), item('b', 0.9), item('c', 0.95)] } };
  const chart = buildRankChart(tiny, 'b')!;
  assert(chart.columns[0].others.length < MIN_BOX && chart.columns[0].box === null, 'no box');
  eq(chart.columns[0].featured!.phrase.text, 'está en el 100 % más preciso de los que hemos medido');
  const tie = chart.columns[2].featured!;
  eq(tie.better, 1); eq(tie.ties, 1); eq(tie.phrase.text, 'está en el 100 % más preciso de los que hemos medido');
  eq(buildRankChart(tiny, 'a')!.columns[2].featured!.phrase.text, 'está en el 100 % más preciso de los que hemos medido');
  eq(buildRankChart(tiny, 'c')!.columns[2].featured!.phrase.text, 'está en el 33,3 % más preciso de los que hemos medido');
  const solo = buildRankChart(tiny, 'a')!.columns[1].featured!;
  assert(solo.topPct === null && solo.nOthers === 0, 'solo');
  eq(solo.phrase.text, 'todavía no hemos medido otros dispositivos en este deporte');
});

test('líneas de recuento y distancia: singular, plural, ninguno, empate en cabeza y huecos diminutos', () => {
  eq(countLine(1, 12)!.line, '1 de 12 lo mide mejor'); eq(countLine(8, 12)!.line, '8 de 12 lo miden mejor');
  eq(countLine(0, 12)!.line, 'Ninguno de los 12 lo mide mejor'); assert(countLine(0, 0) === null, 'no others');
  eq(gapLine('CCC', '0,959', 0.035, formatCcc).line, 'CCC 0,959 · a 0,035 del más preciso');
  eq(gapLine('CCC', '0,995', 0, formatCcc).line, 'CCC 0,995 · es el más preciso');
  eq(gapLine('CCC', '0,995', 0.0002, formatCcc).text, 'a menos de 0,001 del más preciso');
  const tie: SportCorrelationSummary = { ...summary, sports: { running: [item('a', 0.95), item('b', 0.95), item('c', 0.9)], cycling: [item('a', 0.9)], gym: [] } };
  const run = buildRankChart(tie, 'b')!.columns[0];
  const cyc = buildRankChart(tie, 'a')!.columns[1];
  eq(run.featured!.gapLine!.line, 'CCC 0,950 · es el más preciso'); eq(run.featured!.countLine!.line, 'Ninguno de los 2 lo mide mejor');
  assert(cyc.featured!.countLine === null && cyc.featured!.gapLine === null, 'solo: sin recuento ni distancia');
  eq(rankSentence(cyc), 'su concordancia con la Polar H10 (CCC de Lin, media por sesión) es 0,900; todavía no hemos medido otros dispositivos en este deporte.');
});

test('orden de deportes, geometría de móvil y ticks con coma', () => {
  const chart = buildRankChart(summary, 'x', '', RANK_CHART_COMPACT)!;
  eq(chart.columns.map(c => c.sport).join(), 'running,cycling,gym');
  assert(chart.geom === RANK_CHART_COMPACT && chart.columns[2].x1 <= RANK_CHART_COMPACT.right + 1e-9, 'compact');
  eq(chart.yTicks[0].label, '0,00'); eq(chart.yTicks[chart.yTicks.length - 1].label, '1,00');
  assert(buildRankChart(null, 'x') === null, 'null summary');
});

console.log(`device-sport-rank-chart: ${passed} tests OK`);
