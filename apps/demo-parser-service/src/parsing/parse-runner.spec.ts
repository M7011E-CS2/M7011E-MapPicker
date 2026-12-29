import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { ParseRunner } from './parse-runner.js';

/** Real child processes, but running small scripts instead of the parser. */
describe('ParseRunner', () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'parse-runner-spec-'));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  async function runScript(source: string, timeoutMs = 10_000) {
    const script = join(folder, `${Math.random().toString(36).slice(2)}.mjs`);
    await writeFile(script, source);
    class TestRunner extends ParseRunner {
      protected override readonly worker = script;
    }
    const config = { get: () => timeoutMs } as unknown as ConfigService;
    return new TestRunner(config).parse('/tmp/some.dem', '76561198000000001');
  }

  it("returns the worker's answer; the worker gets the path, the uploader and an EMPTY environment", async () => {
    process.env.S3_SECRET_KEY = 'must-not-leak';
    const result = await runScript('process.send({ args: process.argv.slice(2), env: Object.keys(process.env) })');
    delete process.env.S3_SECRET_KEY;
    expect(result).toEqual({ args: ['/tmp/some.dem', '76561198000000001'], env: [] });
  });

  it.each([
    ['crashes', 'process.abort()'],
    ['throws', 'throw new Error("a player name")'],
    ['ends without an answer', ''],
  ])('worker %s → PARSER_ERROR', async (_, source) => {
    await expect(runScript(source)).resolves.toEqual({ ok: false, reason: 'PARSER_ERROR' });
  });

  it('worker hangs in a loop → killed after the timeout, PARSER_ERROR', async () => {
    const started = Date.now();
    await expect(runScript('for (;;) {}', 300)).resolves.toEqual({ ok: false, reason: 'PARSER_ERROR' });
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
