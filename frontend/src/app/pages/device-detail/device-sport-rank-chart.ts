/**
 * Gráfica «frente al resto de dispositivos que hemos medido, por deporte».
 *
 * Eje vertical: la CCC de Lin con Polar H10, media por sesión (cada sesión pesa
 * igual): la misma cifra que la comparativa general (``ccc_global``). En cada
 * deporte: caja y bigotes de los demás dispositivos (un punto negro por
 * dispositivo) y el dispositivo abierto en rojo (punto + línea). Bajo cada
 * deporte, una frase de posición que sale solo de ``rankPhrase`` (un único sitio
 * para cambiar el texto): «Está en el X % más preciso de los que hemos medido»,
 * con X = 100 · (demás con CCC mayor o igual + 1) / (demás + 1).
 * El núcleo (``buildColumnRankChart``) es genérico: la gráfica de HRV, FC en reposo y
 * GPS (``device-score-rank-chart.ts``) usa el mismo con otra escala y otros textos.
 * Funciones puras para poder probarlas sin Angular.
 */
import type { SportCorrelationItem, SportCorrelationSummary, SportKey } from '../../models/sport-validation.model';

export const RANK_SPORT_ORDER: SportKey[] = ['running', 'cycling', 'gym'];
export const RANK_SPORT_LABELS: Record<SportKey, string> = { running: 'Carrera', cycling: 'Ciclismo', gym: 'Fuerza' };
/** Con menos dispositivos no se dibuja la caja (solo los puntos). */
export const MIN_BOX = 3;

/** Solo la zona de la gráfica: los textos de cada deporte van debajo, en HTML, para que cada columna ajuste su texto. */
export interface RankGeometry { width: number; height: number; left: number; right: number; top: number; bottom: number; }
/** Escritorio. */
export const RANK_CHART: RankGeometry = { width: 600, height: 270, left: 70, right: 590, top: 26, bottom: 262 };
/** Móvil: lienzo más estrecho para que el texto no quede diminuto. */
export const RANK_CHART_COMPACT: RankGeometry = { width: 380, height: 260, left: 72, right: 374, top: 26, bottom: 252 };

export interface RankPoint {
  deviceId: string; name: string; value: number; sessions: number;
  cx: number; cy: number; title: string;
}

export interface RankBox {
  x1: number; x2: number;
  q1: number; median: number; q3: number; lo: number; hi: number;
  q1Y: number; medianY: number; q3Y: number; loY: number; hiY: number;
}

/** Recuento de la posición frente a los demás (sobre la CCC). */
export interface RankCounts { better: number; ties: number; worse: number; nOthers: number; }

/** Frase de posición: completa (viñeta, tras «es 0,934; »), en dos líneas (bajo la columna) y en líneas cortas (móvil). */
export interface RankPhrase { text: string; line1: string; line2: string; short: string[]; }

/** Una línea bajo la columna: completa (escritorio), para la viñeta y en líneas cortas (móvil). */
export interface RankLine { line: string; text: string; short: string[]; }

export interface RankFeatured {
  value: number; sessions: number; y: number;
  /** Valor rojo («0,934», «85,0») y prefijo + valor («CCC 0,934», «HRV 85,0»). */
  valueText: string; greyText: string;
  /** Mejor valor de la columna (él incluido) y distancia hasta él (0 si es el más preciso). */
  maxValue: number; gap: number;
  /** «7 de 9 lo miden mejor» (rojo) y «CCC 0,934 · a 0,061 del más preciso» (gris). Null si no hay demás. */
  countLine: RankLine | null; gapLine: RankLine | null;
  /** Demás con CCC estrictamente mayor / igual / menor y total de demás. */
  better: number; ties: number; worse: number; nOthers: number;
  /** Puesto entre todos en %: 100 · (mejores + empatados + 1) / (demás + 1) (null si no hay demás). */
  topPct: number | null;
  phrase: RankPhrase;
  /** Valor rojo junto a la línea: x del extremo derecho e y (encima de la línea; debajo si no cabe). */
  valueX: number; valueY: number;
}

export interface RankColumn {
  /** Clave de la columna (deporte o puntuación). */
  sport: string; label: string;
  /** Viñeta sin datos: «todavía no lo hemos medido en carrera.» */
  noDataText: string;
  x0: number; x1: number; cx: number;
  others: RankPoint[];
  box: RankBox | null;
  featured: RankFeatured | null;
}

export interface RankChart {
  geom: RankGeometry;
  reference: string;
  deviceName: string;
  yMin: number;
  yTicks: { value: number; y: number; label: string }[];
  columns: RankColumn[];
  /** Hay datos del dispositivo abierto en algún deporte. */
  hasFeatured: boolean;
  /** Textos del eje Y (escritorio, aclaración y móvil), de la viñeta y de accesibilidad. */
  axisLabel: string; axisGloss: string; axisLabelCompact: string;
  /** Viñeta: «{sentencePrefix} <b>{valueText}</b>; {frase}.» */
  sentencePrefix: string;
  ariaLabel: string;
}

/** Un dispositivo en una columna, ya con el valor que se pinta. */
export interface RankInputItem { device_id: string; name: string; value: number; sessions?: number | null; }
export interface RankInputColumn {
  key: string; label: string; items: RankInputItem[];
  /** Prefijo de la línea gris («CCC», «HRV»…). */
  greyPrefix: string;
  /** Viñeta sin datos. */
  noDataText: string;
}
/** Escala y textos de una gráfica de columnas. */
export interface RankScale {
  /** Tope del eje (1 para la CCC, 100 para las puntuaciones). */
  max: number;
  /** Mínimo del eje para estos valores (0 salvo negativos). */
  min: (values: number[]) => number;
  /** Paso de las marcas del eje según el rango. */
  step: (range: number) => number;
  format: (v: number) => string;
  tickFormat: (v: number) => string;
  /** Burbuja: «Nombre · Columna · {tooltipValue(v)}». */
  tooltipValue: (v: number) => string;
  /** Texto de la frase cuando no hay otros con los que comparar. */
  noOthersText: string;
  axisLabel: string; axisGloss: string; axisLabelCompact: string;
  sentencePrefix: string; ariaLabel: string;
}

/** Percentil con interpolación lineal (como numpy/matplotlib por defecto). */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Caja de matplotlib: Q1, mediana, Q3 y bigotes hasta el último dato dentro de 1,5 × RIC. */
export function boxStats(values: number[]): { q1: number; median: number; q3: number; lo: number; hi: number } | null {
  const sorted = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const q1 = quantile(sorted, 0.25), median = quantile(sorted, 0.5), q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const inLo = sorted.filter(v => v >= q1 - 1.5 * iqr);
  const inHi = sorted.filter(v => v <= q3 + 1.5 * iqr);
  return { q1, median, q3, lo: inLo[0], hi: inHi[inHi.length - 1] };
}

/** Desplazamiento horizontal estable en [-1, 1] a partir del id (no cambia entre recargas). */
export function jitter(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 2001) / 1000 - 1;
}

/** Límite inferior del eje: 0, o el décimo por debajo si algún valor es negativo. */
export function axisMin(values: number[]): number {
  const min = Math.min(0, ...values.filter(v => Number.isFinite(v)));
  return Math.floor(min * 10) / 10;
}

/** CCC con coma decimal y siempre 3 decimales: «0,934». */
export function formatCcc(v: number): string { return v.toFixed(3).replace('.', ','); }

/** «25 %», «87,5 %» (sin redondear el medio punto). */
export function formatPct(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
  return `${text} %`;
}

/** Etiqueta de eje con coma decimal. */
export function formatTick(v: number): string { return v.toFixed(2).replace('.', ','); }

/** Puesto entre todos (él incluido) en %: 100 · (mejores + empatados + 1) / (demás + 1). Null si no hay demás. */
export function topPct(c: RankCounts): number | null {
  return c.nOthers > 0 ? 100 * (c.better + c.ties + 1) / (c.nOthers + 1) : null;
}

/**
 * Única fuente del texto de posición (frase roja, viñeta y líneas del móvil).
 * Para cambiar la redacción basta con tocar esta función: recibe los recuentos.
 * «Está en el X % más preciso de los que hemos medido», también en el primer y el último puesto.
 */
export function rankPhrase(c: RankCounts, noOthersText = 'todavía no hemos medido otros dispositivos en este deporte'): RankPhrase {
  const top = topPct(c);
  if (top === null) return { text: noOthersText, line1: 'Aún sin otros', line2: 'con los que comparar', short: ['Aún sin otros', 'con los que', 'comparar'] };
  const pct = formatPct(top);
  return { text: `está en el ${pct} más preciso de los que hemos medido`, line1: `Está en el ${pct} más preciso`, line2: 'de los que hemos medido', short: ['Está en el', pct, 'más preciso', 'de los que', 'hemos medido'] };
}

/** Cuántos de los demás tienen un valor estrictamente mejor: «7 de 9 lo miden mejor». Null si no hay demás. */
export function countLine(better: number, nOthers: number): RankLine | null {
  if (nOthers <= 0) return null;
  if (better <= 0) return { line: `Ninguno de los ${nOthers} lo mide mejor`, text: `ninguno de los ${nOthers} lo mide mejor`, short: ['Ninguno', `de los ${nOthers}`, 'lo mide mejor'] };
  const verb = better === 1 ? 'lo mide mejor' : 'lo miden mejor';
  return { line: `${better} de ${nOthers} ${verb}`, text: `${better} de ${nOthers} ${verb}`, short: [`${better} de ${nOthers}`, verb] };
}

/** Distancia al más preciso de la columna: «CCC 0,934 · a 0,061 del más preciso» o «… · es el más preciso». */
export function gapLine(prefix: string, valueText: string, gap: number, format: (v: number) => string): RankLine {
  const head = `${prefix} ${valueText}`;
  if (gap <= 0) return { line: `${head} · es el más preciso`, text: 'es el más preciso', short: [head, 'es el', 'más preciso'] };
  const gapText = format(gap);
  // Más cerca de lo que se puede escribir con estos decimales: no ponemos «a 0,000».
  const zero = format(0);
  const dist = gapText === zero ? `a menos de ${format(Number(zero.replace(',', '.').replace(/0$/, '1')))}` : `a ${gapText}`;
  return { line: `${head} · ${dist} del más preciso`, text: `${dist} del más preciso`, short: [head, `${dist} del`, 'más preciso'] };
}

/** Núcleo común: columnas con caja de los demás, punto rojo del dispositivo abierto y su frase de posición. */
export function buildColumnRankChart(
  input: RankInputColumn[], deviceId: string, deviceName: string, geom: RankGeometry, scale: RankScale, reference: string,
): RankChart {
  const { left, right, top, bottom } = geom;
  const { max } = scale;
  const yMin = scale.min(input.flatMap(c => c.items.map(d => d.value)));
  const y = (v: number) => bottom - (Math.min(Math.max(v, yMin), max) - yMin) / (max - yMin) * (bottom - top);
  const step = scale.step(max - yMin);
  const yTicks: RankChart['yTicks'] = [];
  for (let v = yMin; v <= max + step * 1e-6; v += step) {
    const value = Math.round(v / step) * step;
    yTicks.push({ value, y: y(value), label: scale.tickFormat(value) });
  }
  const width = (right - left) / Math.max(input.length, 1);
  let name = deviceName;
  const columns = input.map((col, i): RankColumn => {
    const x0 = left + i * width, x1 = x0 + width, cx = x0 + width / 2;
    const own = col.items.find(d => d.device_id === deviceId) ?? null;
    const maxValue = col.items.length ? Math.max(...col.items.map(d => d.value)) : NaN;
    if (own && !name) name = own.name;
    const label = col.label;
    const others = col.items.filter(d => d.device_id !== deviceId).map((d): RankPoint => ({
      deviceId: d.device_id, name: d.name, value: d.value, sessions: d.sessions ?? 0,
      cx: cx + jitter(d.device_id) * width * 0.2, cy: y(d.value),
      title: `${d.name} · ${label} · ${scale.tooltipValue(d.value)}`,
    }));
    const stats = others.length >= MIN_BOX ? boxStats(others.map(o => o.value)) : null;
    const half = width * 0.16;
    const box: RankBox | null = stats ? {
      x1: cx - half, x2: cx + half, ...stats,
      q1Y: y(stats.q1), medianY: y(stats.median), q3Y: y(stats.q3), loY: y(stats.lo), hiY: y(stats.hi),
    } : null;
    let featured: RankFeatured | null = null;
    if (own) {
      const fy = y(own.value);
      const worse = others.filter(o => o.value < own.value).length;
      const better = others.filter(o => o.value > own.value).length;
      const nOthers = others.length;
      const ties = nOthers - worse - better;
      const valueText = scale.format(own.value);
      const gap = Math.max(0, maxValue - own.value);
      featured = {
        value: own.value, sessions: own.sessions ?? 0, y: fy, valueText, greyText: `${col.greyPrefix} ${valueText}`,
        maxValue, gap,
        countLine: countLine(better, nOthers),
        gapLine: nOthers > 0 ? gapLine(col.greyPrefix, valueText, gap, scale.format) : null,
        better, ties, worse, nOthers,
        topPct: topPct({ better, ties, worse, nOthers }),
        phrase: rankPhrase({ better, ties, worse, nOthers }, scale.noOthersText),
        valueX: x1 - 8, valueY: fy - 14 > top ? fy - 5 : fy + 13,
      };
    }
    return { sport: col.key, label, noDataText: col.noDataText, x0, x1, cx, others, box, featured };
  });
  return {
    geom, reference, deviceName: name, yMin, yTicks, columns,
    hasFeatured: columns.some(c => c.featured),
    axisLabel: scale.axisLabel, axisGloss: scale.axisGloss, axisLabelCompact: scale.axisLabelCompact,
    sentencePrefix: scale.sentencePrefix, ariaLabel: scale.ariaLabel,
  };
}

export function buildRankChart(
  summary: SportCorrelationSummary | null, deviceId: string, deviceName = '',
  geom: RankGeometry = RANK_CHART, sports: SportKey[] = RANK_SPORT_ORDER,
): RankChart | null {
  if (!summary?.sports) return null;
  const reference = summary.reference || 'Polar H10';
  const input = sports.map((sport): RankInputColumn => {
    const label = summary.sport_labels?.[sport] ?? RANK_SPORT_LABELS[sport];
    const items: SportCorrelationItem[] = summary.sports[sport] ?? [];
    return {
      key: sport, label, greyPrefix: 'CCC', noDataText: `todavía no lo hemos medido en ${label.toLowerCase()}.`,
      items: items.map(d => ({ device_id: d.device_id, name: d.name, value: d.ccc, sessions: d.sessions })),
    };
  });
  const scale: RankScale = {
    max: 1, min: axisMin, step: range => (range / 0.1 > 10 ? 0.2 : 0.1),
    format: formatCcc, tickFormat: formatTick, tooltipValue: v => `CCC ${formatCcc(v)}`,
    noOthersText: 'todavía no hemos medido otros dispositivos en este deporte',
    axisLabel: `CCC de Lin con la ${reference} (media por sesión)`,
    axisGloss: '1 = igual que la banda · 0 = no se parece',
    axisLabelCompact: 'CCC de Lin (media por sesión)',
    sentencePrefix: `su concordancia con la ${reference} (CCC de Lin, media por sesión) es`,
    ariaLabel: '',
  };
  const chart = buildColumnRankChart(input, deviceId, deviceName, geom, scale, reference);
  chart.ariaLabel = `CCC de Lin de ${chart.deviceName} con la ${reference} por deporte frente al resto de dispositivos que hemos medido`;
  return chart;
}

/** Viñeta: «su concordancia con la Polar H10 (CCC de Lin, media por sesión) es 0,934; está en el 80 % más preciso de los que hemos medido.» */
export function rankSentence(col: RankColumn, reference = 'Polar H10'): string {
  const f = col.featured;
  if (!f) return col.noDataText;
  const facts = f.countLine && f.gapLine ? `${f.countLine.text}; ${f.gapLine.text}; ` : '';
  return `su concordancia con la ${reference} (CCC de Lin, media por sesión) es ${formatCcc(f.value)}; ${facts}${f.phrase.text}.`;
}

/** Viñeta genérica (texto plano): «{sentencePrefix} {valor}; {frase}.» o el texto sin datos de la columna. */
export function columnSentence(chart: RankChart, col: RankColumn): string {
  const f = col.featured;
  if (!f) return col.noDataText;
  const facts = f.countLine && f.gapLine ? `${f.countLine.text}; ${f.gapLine.text}; ` : '';
  return `${chart.sentencePrefix} ${f.valueText}; ${facts}${f.phrase.text}.`;
}
