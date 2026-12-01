import type { SportCorrelationRank } from './sport-validation.model';

/** Columnas de la gráfica de puntuaciones: HRV nocturno, FC en reposo y GPS. */
export type ScoreRankKey = 'hrv' | 'hr' | 'gps';

export interface ScoreRankItem {
  device_id: string;
  name: string;
  /** Puntuación de la comparativa general (0–100), la misma cifra que /api/overview/hrv-scores y gps-scores. */
  score: number;
  /** Sesiones nocturnas (HRV y FC en reposo). */
  n_sessions?: number | null;
  /** Modo GPS con la mejor puntuación. */
  best_mode?: string | null;
  rank: SportCorrelationRank;
}

/** Respuesta de GET /api/overview/device-rank-scores. */
export interface DeviceRankScores {
  version: string;
  scale: [number, number];
  labels: Record<ScoreRankKey, string>;
  columns: Record<ScoreRankKey, ScoreRankItem[]>;
}
