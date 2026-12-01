/**
 * Gráfica «dónde queda este dispositivo frente al resto, por deporte».
 *
 * Eje vertical: la misma r de Pearson con Polar H10 de la validación por deporte
 * (segundos agrupados de todas las sesiones). En cada deporte: caja y bigotes de
 * los demás dispositivos (un punto negro por dispositivo) y el dispositivo abierto
 * en rojo (punto + línea). Perc = % de los demás con r menor; «mejores» = % de los
 * demás con r mayor. Funciones puras para poder probarlas sin Angular.
 */
import type { SportCorrelationItem, SportCorrelationSummary, SportKey } from '../../models/sport-validation.model';

export const RANK_SPORT_ORDER: SportKey[] = ['running', 'cycling', 'gym'];
export const RANK_SPORT_LABELS: Record<SportKey, string> = { running: 'Carrera', cycling: 'Ciclismo', gym: 'Fuerza' };
/** Con menos dispositivos no se dibuja la caja (solo los puntos). */
export const MIN_BOX = 3;

export interface RankGeometry { width: number; height: number; left: number; right: number; top: number; bottom: number; }
/** Escritorio. */
export const RANK_CHART: RankGeometry = { width: 600, height: 326, left: 70, right: 590, top: 26, bottom: 262 };
/** Móvil: lienzo más estrecho para que el texto no quede diminuto. */
export const RANK_CHART_COMPACT: RankGeometry = { width: 380, height: 318, left: 58, right: 374, top: 26, bottom: 252 };

export interface RankPoint {
  deviceId: string; name: string; r: number; sessions: number; n: number;
  cx: number; cy: number; title: string;
}

export interface RankBox {
  x1: number; x2: number;
  q1: number; median: number; q3: number; lo: number; hi: number;
  q1Y: number; medianY: number; q3Y: number; loY: number; hiY: number;
}

export interface RankFeatured {
  r: number; sessions: number; n: number; y: number;
  perc: number | null; betterPct: number | null; better: number | null; nOthers: number;
}

export interface RankColumn {
  sport: SportKey; label: string;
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
  yTicks: { value: number; y: number }[];
  columns: RankColumn[];
  /** Hay datos del dispositivo abierto en algún deporte. */
  hasFeatured: boolean;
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

/** Límite inferior del eje: 0, o el décimo por debajo si alguna r es negativa. */
export function axisMin(values: number[]): number {
  const min = Math.min(0, ...values.filter(v => Number.isFinite(v)));
  return Math.floor(min * 10) / 10;
}

export function formatR(r: number): string { return r.toFixed(2); }
export function formatPct(v: number): string { return `${Math.round(v)} %`; }

export function buildRankChart(
  summary: SportCorrelationSummary | null, deviceId: string, deviceName = '',
  geom: RankGeometry = RANK_CHART, sports: SportKey[] = RANK_SPORT_ORDER,
): RankChart | null {
  if (!summary?.sports) return null;
  const { left, right, top, bottom } = geom;
  const all = sports.flatMap(s => (summary.sports[s] ?? []).map(d => d.r));
  const yMin = axisMin(all);
  const y = (r: number) => bottom - (Math.min(Math.max(r, yMin), 1) - yMin) / (1 - yMin) * (bottom - top);
  const step = (1 - yMin) / 0.1 > 10 ? 0.2 : 0.1;
  const yTicks: { value: number; y: number }[] = [];
  for (let v = yMin; v <= 1 + 1e-9; v += step) yTicks.push({ value: Math.round(v * 100) / 100, y: y(v) });
  const width = (right - left) / sports.length;
  let name = deviceName;
  const columns = sports.map((sport, i): RankColumn => {
    const x0 = left + i * width, x1 = x0 + width, cx = x0 + width / 2;
    const items: SportCorrelationItem[] = summary.sports[sport] ?? [];
    const own = items.find(d => d.device_id === deviceId) ?? null;
    if (own && !name) name = own.name;
    const others = items.filter(d => d.device_id !== deviceId).map((d): RankPoint => ({
      deviceId: d.device_id, name: d.name, r: d.r, sessions: d.sessions, n: d.n,
      cx: cx + jitter(d.device_id) * width * 0.2, cy: y(d.r),
      title: `${d.name} · r ${formatR(d.r)} · ${d.sessions} ses.`,
    }));
    const stats = others.length >= MIN_BOX ? boxStats(others.map(o => o.r)) : null;
    const half = width * 0.16;
    const box: RankBox | null = stats ? {
      x1: cx - half, x2: cx + half, ...stats,
      q1Y: y(stats.q1), medianY: y(stats.median), q3Y: y(stats.q3), loY: y(stats.lo), hiY: y(stats.hi),
    } : null;
    let featured: RankFeatured | null = null;
    if (own) {
      featured = {
        r: own.r, sessions: own.sessions, n: own.n, y: y(own.r),
        perc: own.rank?.perc ?? null, betterPct: own.rank?.better_pct ?? null,
        better: own.rank?.better ?? null, nOthers: own.rank?.n_others ?? others.length,
      };
    }
    return { sport, label: summary.sport_labels?.[sport] ?? RANK_SPORT_LABELS[sport], x0, x1, cx, others, box, featured };
  });
  return {
    geom, reference: summary.reference || 'Polar H10', deviceName: name, yMin, yTicks, columns,
    hasFeatured: columns.some(c => c.featured),
  };
}

/** Texto rojo bajo cada deporte: «r 0.96 · Perc 25 %». */
export function featuredCaption(f: RankFeatured): string {
  return f.perc == null ? `r ${formatR(f.r)}` : `r ${formatR(f.r)} · Perc ${formatPct(f.perc)}`;
}

/** Frase por deporte como la del vídeo: «el 73 % de los dispositivos obtiene mejores resultados». */
export function rankSentence(col: RankColumn): string {
  const f = col.featured;
  if (!f) return `${col.label}: sin dato de este dispositivo.`;
  if (f.nOthers === 0 || f.betterPct == null) return `${col.label}: r ${formatR(f.r)}; no hay otros dispositivos con datos.`;
  return `${col.label}: el ${formatPct(f.betterPct)} de los dispositivos obtiene mejores resultados `
    + `(${f.better} de ${f.nOthers}).`;
}
