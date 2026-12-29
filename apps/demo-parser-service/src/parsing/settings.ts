import type { ConfigService } from '@nestjs/config';

/** A positive number from the environment, or `fallback` when it is not set. A bad value stops the service at startup. */
export function positiveNumberSetting(config: ConfigService, key: string, fallback: number): number {
  const raw = config.get<string | number>(key);
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${key} must be a positive number, got "${raw}"`);
  return value;
}
