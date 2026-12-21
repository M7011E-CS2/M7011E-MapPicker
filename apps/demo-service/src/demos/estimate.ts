/**
 * The "how long until my demo is done" estimate for GET /api/demos/:id. Pure functions:
 * DemosService loads the numbers from Postgres and RabbitMQ, these only do the arithmetic.
 *
 * Model: parsing a demo takes `fixedMs + sizeBytes × msPerByte` (download, parse, publish).
 * The two numbers come from a straight-line fit (regr_intercept / regr_slope) over the last
 * PARSED demos, or from configured defaults while there is too little history.
 */

const BYTES_PER_MB = 1024 * 1024;

/** A fit needs at least this many PARSED demos before it replaces the defaults. */
export const MIN_ROWS_FOR_FIT = 10;

export interface EstimateModel {
  fixedMs: number;
  msPerByte: number;
}

/** The result of the regression query. intercept/slope are NULL when Postgres can't fit a line. */
export interface RegressionFit {
  rows: number;
  intercept: number | null;
  slope: number | null;
}

/** The configured fallback: DEMO_ESTIMATE_FIXED_MS and DEMO_ESTIMATE_MS_PER_MB. */
export interface EstimateDefaults {
  fixedMs: number;
  msPerMb: number;
}

/** What is in the queue in front of this demo (QUEUED/PROCESSING with an earlier queued_at). */
export interface QueueAhead {
  count: number;
  bytes: number;
  /** Time the PROCESSING demos ahead have already been running, summed. */
  processingElapsedMs: number;
}

export interface EstimateInput {
  model: EstimateModel;
  ahead: QueueAhead;
  /** Parser pods consuming the queue (consumerCount). Below 1 is treated as 1. */
  workers: number;
  ownSizeBytes: number;
  /** How long this demo itself has been PROCESSING; 0 while QUEUED. */
  ownElapsedMs: number;
}

/**
 * The fit, if it is usable: enough rows, and both numbers present and not negative
 * (a negative fixed time or speed would be nonsense). Otherwise both defaults, never a mix.
 */
export function chooseModel(fit: RegressionFit, defaults: EstimateDefaults): EstimateModel {
  const usable =
    fit.rows >= MIN_ROWS_FOR_FIT &&
    fit.intercept !== null &&
    fit.slope !== null &&
    Number.isFinite(fit.intercept) &&
    Number.isFinite(fit.slope) &&
    fit.intercept >= 0 &&
    fit.slope >= 0;
  if (usable) return { fixedMs: fit.intercept as number, msPerByte: fit.slope as number };
  return { fixedMs: defaults.fixedMs, msPerByte: defaults.msPerMb / BYTES_PER_MB };
}

/**
 * Seconds until this demo is done, rounded:
 *   workAhead = count × fixedMs + bytes × msPerByte − time already spent on PROCESSING demos ahead
 *   own       = fixedMs + ownSize × msPerByte − time this demo has already been PROCESSING
 *   seconds   = max(0, workAhead / workers + own)
 * workAhead is never below 0: a demo ahead that runs longer than expected can't make ours faster.
 */
export function estimateSecondsLeft(input: EstimateInput): number {
  const { model, ahead, ownSizeBytes, ownElapsedMs } = input;
  const workers = Math.max(1, input.workers);
  const workAheadMs = Math.max(
    0,
    ahead.count * model.fixedMs + ahead.bytes * model.msPerByte - ahead.processingElapsedMs,
  );
  const ownMs = model.fixedMs + ownSizeBytes * model.msPerByte - ownElapsedMs;
  return Math.max(0, Math.round((workAheadMs / workers + ownMs) / 1000));
}
