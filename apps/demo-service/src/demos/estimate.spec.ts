import { MIN_ROWS_FOR_FIT, chooseModel, estimateSecondsLeft, type EstimateModel } from './estimate.js';

const MB = 1024 * 1024;
const defaults = { fixedMs: 2000, msPerMb: 20 };
const nothingAhead = { count: 0, bytes: 0, processingElapsedMs: 0 };

describe('chooseModel', () => {
  it('uses the fit when there are enough rows and both numbers are sensible', () => {
    expect(chooseModel({ rows: 50, intercept: 1500, slope: 0.00003 }, defaults)).toEqual({
      fixedMs: 1500,
      msPerByte: 0.00003,
    });
  });

  it('a zero intercept or slope is still a usable fit', () => {
    expect(chooseModel({ rows: 10, intercept: 0, slope: 0 }, defaults)).toEqual({ fixedMs: 0, msPerByte: 0 });
  });

  it.each([
    ['too few rows', { rows: MIN_ROWS_FOR_FIT - 1, intercept: 1500, slope: 0.00003 }],
    ['no rows', { rows: 0, intercept: null, slope: null }],
    ['NULL intercept (all demos the same size)', { rows: 20, intercept: null, slope: null }],
    ['negative intercept', { rows: 20, intercept: -50, slope: 0.00003 }],
    ['negative slope', { rows: 20, intercept: 1500, slope: -0.00001 }],
  ])('falls back to both defaults: %s', (_, fit) => {
    expect(chooseModel(fit, defaults)).toEqual({ fixedMs: 2000, msPerByte: 20 / MB });
  });
});

describe('estimateSecondsLeft', () => {
  const model: EstimateModel = { fixedMs: 2000, msPerByte: 20 / MB }; // 2 s + 20 ms per MiB

  it('empty queue: only this demo (2 s + 100 MiB × 20 ms = 4 s)', () => {
    expect(estimateSecondsLeft({ model, ahead: nothingAhead, workers: 1, ownSizeBytes: 100 * MB, ownElapsedMs: 0 })).toBe(4);
  });

  it('adds the demos ahead (3 × 2 s + 300 MiB × 20 ms = 12 s) to our own 4 s', () => {
    const ahead = { count: 3, bytes: 300 * MB, processingElapsedMs: 0 };
    expect(estimateSecondsLeft({ model, ahead, workers: 1, ownSizeBytes: 100 * MB, ownElapsedMs: 0 })).toBe(16);
  });

  it('splits the work ahead across the parser pods (12 s / 3 + 4 s = 8 s)', () => {
    const ahead = { count: 3, bytes: 300 * MB, processingElapsedMs: 0 };
    expect(estimateSecondsLeft({ model, ahead, workers: 3, ownSizeBytes: 100 * MB, ownElapsedMs: 0 })).toBe(8);
  });

  it('subtracts the time already spent on PROCESSING demos ahead (12 s − 5 s + 4 s = 11 s)', () => {
    const ahead = { count: 3, bytes: 300 * MB, processingElapsedMs: 5000 };
    expect(estimateSecondsLeft({ model, ahead, workers: 1, ownSizeBytes: 100 * MB, ownElapsedMs: 0 })).toBe(11);
  });

  it('a demo ahead that overran never makes the work ahead negative', () => {
    const ahead = { count: 1, bytes: 100 * MB, processingElapsedMs: 60_000 };
    expect(estimateSecondsLeft({ model, ahead, workers: 1, ownSizeBytes: 100 * MB, ownElapsedMs: 0 })).toBe(4);
  });

  it('while PROCESSING, counts down by the time already spent (4 s − 1.5 s ≈ 3 s)', () => {
    expect(estimateSecondsLeft({ model, ahead: nothingAhead, workers: 1, ownSizeBytes: 100 * MB, ownElapsedMs: 1500 })).toBe(3);
  });

  it('never negative, even when parsing takes longer than expected', () => {
    expect(estimateSecondsLeft({ model, ahead: nothingAhead, workers: 1, ownSizeBytes: 100 * MB, ownElapsedMs: 60_000 })).toBe(0);
  });

  it.each([0, -2])('treats %d workers as 1', (workers) => {
    const ahead = { count: 3, bytes: 300 * MB, processingElapsedMs: 0 };
    expect(estimateSecondsLeft({ model, ahead, workers, ownSizeBytes: 100 * MB, ownElapsedMs: 0 })).toBe(16);
  });
});
