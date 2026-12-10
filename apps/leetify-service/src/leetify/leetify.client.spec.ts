import { ConfigService } from '@nestjs/config';
import { LeetifyClient } from './leetify.client.js';
import { LeetifyNotFoundError, LeetifyUnavailableError } from './leetify.errors.js';

const BASE_URL = 'https://leetify.test';
const STEAM_ID = '76561198000000001';
const API_KEY = 'test-api-key';

/** Builds a fetch Response with a JSON body. */
function jsonResponse(status: number, body: unknown = {}, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('LeetifyClient', () => {
  let client: LeetifyClient;
  let fetchMock: ReturnType<typeof vi.fn>;
  let sleepSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const config = new ConfigService({
      LEETIFY_BASE_URL: BASE_URL,
      LEETIFY_API_KEY: API_KEY,
      LEETIFY_TIMEOUT_MS: '1000',
    });
    client = new LeetifyClient(config);

    // Never call the real Leetify API from tests (AGENTS.md).
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // Replace the real wait so retry tests run instantly, and record the delays used.
    sleepSpy = vi.fn().mockResolvedValue(undefined);
    (client as unknown as { sleep: typeof sleepSpy }).sleep = sleepSpy;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws at startup when LEETIFY_BASE_URL is missing', () => {
    expect(() => new LeetifyClient(new ConfigService({ LEETIFY_API_KEY: API_KEY }))).toThrow();
  });

  it('throws at startup when LEETIFY_API_KEY is missing', () => {
    expect(() => new LeetifyClient(new ConfigService({ LEETIFY_BASE_URL: BASE_URL }))).toThrow();
  });

  describe('successful requests', () => {
    it('getProfile calls /v3/profile with steam64_id and returns the body', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { steam64_id: STEAM_ID, name: 'player' }));

      const profile = await client.getProfile(STEAM_ID);

      expect(profile).toEqual({ steam64_id: STEAM_ID, name: 'player' });
      const calledUrl = fetchMock.mock.calls[0][0] as URL;
      expect(calledUrl.toString()).toBe(`${BASE_URL}/v3/profile?steam64_id=${STEAM_ID}`);
    });

    it('getProfileMatches calls /v3/profile/matches with steam64_id', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, [{ id: 'm1' }]));

      await expect(client.getProfileMatches(STEAM_ID)).resolves.toEqual([{ id: 'm1' }]);
      const calledUrl = fetchMock.mock.calls[0][0] as URL;
      expect(calledUrl.toString()).toBe(`${BASE_URL}/v3/profile/matches?steam64_id=${STEAM_ID}`);
    });

    it('getMatch URL-encodes the game id so it cannot change the path', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { id: 'x' }));

      await client.getMatch('../admin?x=1');

      const calledUrl = fetchMock.mock.calls[0][0] as URL;
      expect(calledUrl.pathname).toBe('/v2/matches/..%2Fadmin%3Fx%3D1');
      expect(calledUrl.search).toBe('');
    });

    it('sends the API key as a Bearer token', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200));

      await client.getProfile(STEAM_ID);

      const init = fetchMock.mock.calls[0][1] as RequestInit;
      expect(init.headers).toEqual({ Accept: 'application/json', Authorization: `Bearer ${API_KEY}` });
    });
  });

  describe('failures', () => {
    it.each([401, 403])('%i (API key rejected) → LeetifyUnavailableError without retrying', async (status) => {
      fetchMock.mockResolvedValue(jsonResponse(status, { error: 'A valid API key is required' }));

      await expect(client.getProfile(STEAM_ID)).rejects.toThrow(/API key rejected/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sleepSpy).not.toHaveBeenCalled();
    });

    it('404 → LeetifyNotFoundError without retrying', async () => {
      fetchMock.mockResolvedValue(jsonResponse(404));

      await expect(client.getProfile(STEAM_ID)).rejects.toBeInstanceOf(LeetifyNotFoundError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('429 then 200 → retries and succeeds, using exponential backoff', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(429))
        .mockResolvedValueOnce(jsonResponse(429))
        .mockResolvedValueOnce(jsonResponse(200, { id: 'm1' }));

      await expect(client.getMatch('m1')).resolves.toEqual({ id: 'm1' });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(sleepSpy.mock.calls).toEqual([[500], [1000]]);
    });

    it('429 with Retry-After → waits that many seconds', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(429, {}, { 'Retry-After': '2' }))
        .mockResolvedValueOnce(jsonResponse(200));

      await client.getProfile(STEAM_ID);

      expect(sleepSpy).toHaveBeenCalledWith(2000);
    });

    it('caps a huge Retry-After at 10 seconds', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(429, {}, { 'Retry-After': '3600' }))
        .mockResolvedValueOnce(jsonResponse(200));

      await client.getProfile(STEAM_ID);

      expect(sleepSpy).toHaveBeenCalledWith(10_000);
    });

    it('429 on every attempt → LeetifyUnavailableError after 3 attempts', async () => {
      fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(429)));

      await expect(client.getProfile(STEAM_ID)).rejects.toBeInstanceOf(LeetifyUnavailableError);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('network error / timeout → retries, then LeetifyUnavailableError', async () => {
      fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

      await expect(client.getProfile(STEAM_ID)).rejects.toBeInstanceOf(LeetifyUnavailableError);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('400 → LeetifyUnavailableError without retrying', async () => {
      fetchMock.mockResolvedValue(jsonResponse(400));

      await expect(client.getProfile(STEAM_ID)).rejects.toBeInstanceOf(LeetifyUnavailableError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
