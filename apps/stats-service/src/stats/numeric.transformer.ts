import type { ValueTransformer } from 'typeorm';

/**
 * The pg driver returns NUMERIC columns as strings (to never lose precision).
 * Our values are small (winrate 0–1, ratings), so a JS number is exact enough.
 */
export const numericTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};
