import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ParseResult } from './demo-reader.js';
import { positiveNumberSetting } from './settings.js';

/** The compiled worker lies next to this file in dist/. */
const WORKER = fileURLToPath(new URL('./parse-worker.js', import.meta.url));

/** Runs parse-worker.ts in a child process and stops it when it takes too long. */
@Injectable()
export class ParseRunner {
  private readonly timeoutMs: number;
  /** Replaced in tests by small scripts that crash or hang. */
  protected readonly worker: string = WORKER;

  constructor(config: ConfigService) {
    this.timeoutMs = positiveNumberSetting(config, 'PARSE_TIMEOUT_MS', 120_000);
  }

  /** Never rejects: a crash, a timeout or a worker that doesn't start is a PARSER_ERROR. */
  parse(path: string, uploader: string): Promise<ParseResult> {
    return new Promise((resolve) => {
      const child = fork(this.worker, [path, uploader], {
        env: {}, // no secrets: the parser handles untrusted files
        execArgv: [], // don't inherit --inspect and the like
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'], // its output could contain player names
      });
      const finish = (result: ParseResult) => {
        clearTimeout(timer);
        child.kill('SIGKILL'); // no effect if it has already ended
        resolve(result); // only the first call counts
      };
      const failed: ParseResult = { ok: false, reason: 'PARSER_ERROR' };
      const timer = setTimeout(() => finish(failed), this.timeoutMs);
      child.once('message', (message) => finish(message as ParseResult));
      child.once('error', () => finish(failed));
      child.once('exit', () => finish(failed));
    });
  }
}
