import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LeetifyNotFoundError, LeetifyUnavailableError } from './leetify.errors.js';
import type { LeetifyMatch, LeetifyProfile } from './leetify.types.js';

/** Total tries per request (1 first try + 2 retries). */
const MAX_ATTEMPTS = 3;
/** Backoff when Leetify gives no Retry-After header: 500 ms, 1000 ms, ... */
const BASE_BACKOFF_MS = 500;
/** Never wait longer than this between two tries, whatever Retry-After says. */
const MAX_BACKOFF_MS = 10_000;
/** Status codes worth retrying: rate limited, or a temporary server/gateway problem. */
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
/** Leetify rejected our API key: a configuration problem, retrying will not help. */
const AUTH_FAILED_STATUSES = new Set([401, 403]);

/**
 * Thin HTTP client for the Leetify public API.
 * Every request is signed with our API key (LEETIFY_API_KEY): Leetify rejects requests without one.
 * Limits per key: 60 requests/minute and 10,000/day (429 + Retry-After when exceeded).
 * Caching is not done here; callers wrap this client with the Redis cache.
 */
@Injectable()
export class LeetifyClient {
  private readonly logger = new Logger(LeetifyClient.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly apiKey: string;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>('LEETIFY_BASE_URL'); // fail fast if missing
    this.apiKey = config.getOrThrow<string>('LEETIFY_API_KEY'); // never logged
    this.timeoutMs = Number(config.get<string>('LEETIFY_TIMEOUT_MS', '5000'));
  }

  getProfile(steam64Id: string): Promise<LeetifyProfile> {
    return this.get<LeetifyProfile>('/v3/profile', { steam64_id: steam64Id });
  }

  getProfileMatches(steam64Id: string): Promise<LeetifyMatch[]> {
    return this.get<LeetifyMatch[]>('/v3/profile/matches', { steam64_id: steam64Id });
  }

  getMatch(gameId: string): Promise<LeetifyMatch> {
    return this.get<LeetifyMatch>(`/v2/matches/${encodeURIComponent(gameId)}`);
  }

  /**
   * GET with timeout and retry/backoff.
   * - 2xx → parsed JSON
   * - 404 → LeetifyNotFoundError (no retry, it will not change)
   * - 401 / 403 → LeetifyUnavailableError (no retry), logged as an API key problem
   * - 429 / 502 / 503 / 504 / network error / timeout → retry, then LeetifyUnavailableError
   * - any other status → LeetifyUnavailableError (no retry)
   */
  private async get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = new URL(path, this.baseUrl);
    // URLSearchParams encodes the values, so user input cannot change the URL structure.
    url.search = new URLSearchParams(query).toString();

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      let response: Response;
      try {
        response = await fetch(url, {
          headers: { Accept: 'application/json', Authorization: `Bearer ${this.apiKey}` },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        // Network failure or timeout. Log only the path: the query holds a Steam ID (personal data).
        this.logger.warn(`Leetify ${path} failed (attempt ${attempt}/${MAX_ATTEMPTS}): ${String(error)}`);
        if (attempt === MAX_ATTEMPTS) {
          throw new LeetifyUnavailableError(`Leetify ${path} unreachable after ${MAX_ATTEMPTS} attempts`);
        }
        await this.sleep(this.backoffMs(attempt, null));
        continue;
      }

      if (response.ok) {
        return (await response.json()) as T;
      }
      if (response.status === 404) {
        throw new LeetifyNotFoundError(path);
      }
      if (AUTH_FAILED_STATUSES.has(response.status)) {
        this.logger.error(`Leetify rejected the API key (${response.status}): check LEETIFY_API_KEY`);
        throw new LeetifyUnavailableError(`Leetify ${path} returned ${response.status} (API key rejected)`);
      }
      if (!RETRYABLE_STATUSES.has(response.status)) {
        throw new LeetifyUnavailableError(`Leetify ${path} returned ${response.status}`);
      }

      this.logger.warn(`Leetify ${path} returned ${response.status} (attempt ${attempt}/${MAX_ATTEMPTS})`);
      if (attempt === MAX_ATTEMPTS) {
        throw new LeetifyUnavailableError(
          `Leetify ${path} returned ${response.status} after ${MAX_ATTEMPTS} attempts`,
        );
      }
      await this.sleep(this.backoffMs(attempt, response.headers.get('retry-after')));
    }

    // Unreachable: the loop always returns or throws. Satisfies the type checker.
    throw new LeetifyUnavailableError(`Leetify ${path} failed`);
  }

  /** Use Retry-After (seconds) when Leetify sends it, else exponential backoff. Capped. */
  private backoffMs(attempt: number, retryAfterHeader: string | null): number {
    const retryAfterSeconds = Number(retryAfterHeader);
    const wanted =
      retryAfterHeader !== null && Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
        ? retryAfterSeconds * 1000
        : BASE_BACKOFF_MS * 2 ** (attempt - 1);
    return Math.min(wanted, MAX_BACKOFF_MS);
  }

  /** Separate method so unit tests can replace it and not really wait. */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
