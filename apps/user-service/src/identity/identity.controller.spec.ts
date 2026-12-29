import type { TokenVerifier } from 'auth';
import type { Response } from 'express';
import type { UsersService } from '../users/users.service.js';
import { IdentityController } from './identity.controller.js';

const USER_ID = 'b6f1c7e2-0000-4000-8000-000000000001';
const STEAM64_ID = '76561198034202275';

describe('IdentityController', () => {
  const verifier = { verify: vi.fn() };
  const users = { findSteam64Id: vi.fn() };
  const controller = new IdentityController(
    verifier as unknown as TokenVerifier,
    users as unknown as UsersService,
  );

  /** Calls the route and returns the headers it set. The status stays Nest's default 200. */
  async function call(authorization?: string) {
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (name: string, value: string) => {
        headers[name] = value;
      },
    };
    await expect(controller.getIdentity(authorization, res as unknown as Response)).resolves.toBeUndefined();
    return headers;
  }

  beforeEach(() => vi.resetAllMocks());

  it.each([
    ['no Authorization header', undefined],
    ['not a Bearer token', 'Basic abc'],
  ])('%s → no X-Steam64-Id, nothing verified or looked up', async (_, header) => {
    expect(await call(header)).toEqual({ 'Cache-Control': 'no-store' });
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(users.findSteam64Id).not.toHaveBeenCalled();
  });

  it('invalid or expired token → no X-Steam64-Id, no lookup', async () => {
    verifier.verify.mockResolvedValue(null);
    expect(await call('Bearer bad')).toEqual({ 'Cache-Control': 'no-store' });
    expect(users.findSteam64Id).not.toHaveBeenCalled();
  });

  // No user row, no Steam64 ID and no consent all give null: see UsersService.findSteam64Id.
  it('valid token, but no Steam64 ID to share → no X-Steam64-Id', async () => {
    verifier.verify.mockResolvedValue({ sub: USER_ID });
    users.findSteam64Id.mockResolvedValue(null);
    expect(await call('Bearer good')).toEqual({ 'Cache-Control': 'no-store' });
  });

  it('valid token with consent and a linked Steam64 ID → X-Steam64-Id', async () => {
    verifier.verify.mockResolvedValue({ sub: USER_ID });
    users.findSteam64Id.mockResolvedValue(STEAM64_ID);
    expect(await call('Bearer good')).toEqual({ 'Cache-Control': 'no-store', 'X-Steam64-Id': STEAM64_ID });
    expect(verifier.verify).toHaveBeenCalledWith('good');
    expect(users.findSteam64Id).toHaveBeenCalledWith(USER_ID);
  });

  it('database error → thrown (500), so the gateway denies the request', async () => {
    verifier.verify.mockResolvedValue({ sub: USER_ID });
    users.findSteam64Id.mockRejectedValue(new Error('connection lost'));
    const res = { setHeader: vi.fn() } as unknown as Response;
    await expect(controller.getIdentity('Bearer good', res)).rejects.toThrow('connection lost');
  });
});
