import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { CLEANUP_LOCK_KEY, DemoCleanupJob } from './demo-cleanup.job.js';
import type { DemosService } from './demos.service.js';

describe('DemoCleanupJob', () => {
  let demos: Record<'resendUnpublished' | 'removeAbandoned' | 'failStuck' | 'removeExpired', ReturnType<typeof vi.fn>>;
  let runner: { connect: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };
  let settings: Record<string, string>;

  const makeJob = () =>
    new DemoCleanupJob(
      demos as unknown as DemosService,
      { createQueryRunner: () => runner } as unknown as DataSource,
      { get: (key: string) => settings[key] } as unknown as ConfigService,
    );

  /** pg_try_advisory_lock answers `locked`; the unlock answers anything. */
  function lockResult(locked: boolean) {
    runner.query.mockImplementation(async (sql: string) => (sql.includes('pg_try_advisory_lock') ? [{ locked }] : [{}]));
  }

  beforeEach(() => {
    demos = {
      resendUnpublished: vi.fn().mockResolvedValue(0),
      removeAbandoned: vi.fn().mockResolvedValue(0),
      failStuck: vi.fn().mockResolvedValue(0),
      removeExpired: vi.fn().mockResolvedValue(0),
    };
    runner = { connect: vi.fn().mockResolvedValue(undefined), query: vi.fn(), release: vi.fn().mockResolvedValue(undefined) };
    settings = {};
    lockResult(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('with the lock: runs all four steps in order, then unlocks and releases the connection', async () => {
    await makeJob().runOnce();

    expect(runner.query.mock.calls[0]).toEqual(['SELECT pg_try_advisory_lock($1) AS locked', [CLEANUP_LOCK_KEY]]);
    const order = [demos.resendUnpublished, demos.removeAbandoned, demos.failStuck, demos.removeExpired].map(
      (fn) => fn.mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(runner.query.mock.calls.at(-1)).toEqual(['SELECT pg_advisory_unlock($1)', [CLEANUP_LOCK_KEY]]);
    expect(runner.release).toHaveBeenCalled();
  });

  it('another pod holds the lock → skips this round, no step runs', async () => {
    lockResult(false);
    await makeJob().runOnce();

    expect(demos.resendUnpublished).not.toHaveBeenCalled();
    expect(demos.removeExpired).not.toHaveBeenCalled();
    expect(runner.query).toHaveBeenCalledTimes(1); // no unlock: we never had it
    expect(runner.release).toHaveBeenCalled();
  });

  it('a failing step → logged, still unlocks and releases; never throws', async () => {
    demos.failStuck.mockRejectedValue(new Error('connection lost'));
    await expect(makeJob().runOnce()).resolves.toBeUndefined();

    expect(demos.removeExpired).not.toHaveBeenCalled();
    expect(runner.query.mock.calls.at(-1)?.[0]).toBe('SELECT pg_advisory_unlock($1)');
    expect(runner.release).toHaveBeenCalled();
  });

  it('database down (no connection) → logged, never throws', async () => {
    runner.connect.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(makeJob().runOnce()).resolves.toBeUndefined();
    expect(runner.release).toHaveBeenCalled();
  });

  it('a run still going → the next tick on this pod is skipped', async () => {
    let finish: () => void = () => undefined;
    demos.resendUnpublished.mockReturnValue(new Promise<number>((resolve) => (finish = () => resolve(0))));
    const job = makeJob();

    const first = job.runOnce();
    await job.runOnce(); // overlaps the first
    finish();
    await first;

    expect(runner.connect).toHaveBeenCalledTimes(1);
  });

  it('runs every DEMO_CLEANUP_INTERVAL_SECONDS and stops on shutdown', async () => {
    vi.useFakeTimers();
    settings.DEMO_CLEANUP_INTERVAL_SECONDS = '30';
    const job = makeJob();
    const runOnce = vi.spyOn(job, 'runOnce').mockResolvedValue(undefined);

    job.onModuleInit();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(runOnce).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runOnce).toHaveBeenCalledTimes(1);

    job.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runOnce).toHaveBeenCalledTimes(1);
  });
});
