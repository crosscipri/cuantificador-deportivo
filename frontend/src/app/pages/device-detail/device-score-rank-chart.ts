/**
 * Gráfica «frente al resto de dispositivos que hemos medido, en HRV, FC en reposo y GPS».
 *
 * Mismo dibujo y misma frase que la gráfica por deporte (``buildColumnRankChart``),
 * pero con las puntuaciones 0–100 de la comparativa general:
 * - HRV y FC en reposo: ``hrv_score`` y ``hr_score`` de /api/overview/hrv-scores
 *   (media Fisher-Z de la r de Pearson de cada noche frente a la Polar, × 100).
 * - GPS: ``global_score`` de /api/overview/gps-scores.
 * Funciones puras para poder probarlas sin Angular.
 */
import type { DeviceRankScores, ScoreRankKey } from '../../models/device-rank-scores.model';
import { RANK_CHART, RankChart, RankGeometry, RankInputColumn, RankScale, buildColumnRankChart } from './device-sport-rank-chart';

export const SCORE_RANK_ORDER: ScoreRankKey[] = ['hrv', 'hr', 'gps'];
export const SCORE_RANK_LABELS: Record<ScoreRankKey, string> = { hrv: 'HRV', hr: 'FC en reposo', gps: 'GPS' };
/** Prefijo corto de la línea gris bajo cada columna («HRV 85,0», «FC 88,4», «GPS 98,4»). */
export const SCORE_RANK_SHORT: Record<ScoreRankKey, string> = { hrv: 'HRV', hr: 'FC', gps: 'GPS' };

/** Puntuación con coma y un decimal, como la comparativa general: «85,0». */
export function formatScore(v: number): string { return v.toFixed(1).replace('.', ','); }

/** Mínimo del eje: 0, o la veintena por debajo si alguna puntuación es negativa. */
export function scoreAxisMin(values: number[]): number {
  const min = Math.min(0, ...values.filter(v => Number.isFinite(v)));
  return Math.floor(min / 20) * 20;
}

export const SCORE_SCALE: RankScale = {
  max: 100, min: scoreAxisMin, step: range => (range > 100 ? 40 : 20),
  format: formatScore, tickFormat: v => String(Math.round(v)), tooltipValue: formatScore,
  noOthersText: 'todavía no hemos medido otros dispositivos con esta puntuación',
  axisLabel: 'Puntuación de la comparativa general (0–100)',
  axisGloss: '100 = lo más preciso · 0 = lo menos preciso',
  axisLabelCompact: 'Puntuación (0–100)',
  sentencePrefix: 'su puntuación en nuestra comparativa general es',
  ariaLabel: '',
};

export function buildScoreRankChart(
  data: DeviceRankScores | null, deviceId: string, deviceName = '',
  geom: RankGeometry = RANK_CHART, keys: ScoreRankKey[] = SCORE_RANK_ORDER,
): RankChart | null {
  if (!data?.columns) return null;
  const input = keys.map((key): RankInputColumn => {
    const label = data.labels?.[key] ?? SCORE_RANK_LABELS[key];
    return {
      key, label, greyPrefix: SCORE_RANK_SHORT[key], noDataText: `todavía no lo hemos medido en ${label}.`,
      items: (data.columns[key] ?? []).map(d => ({ device_id: d.device_id, name: d.name, value: d.score, sessions: d.n_sessions ?? null })),
    };
  });
  const chart = buildColumnRankChart(input, deviceId, deviceName, geom, SCORE_SCALE, 'Polar H10');
  chart.ariaLabel = `Puntuaciones de ${chart.deviceName} en HRV, FC en reposo y GPS frente al resto de dispositivos que hemos medido`;
  return chart;
}
