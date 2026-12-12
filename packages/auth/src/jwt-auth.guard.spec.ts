import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose';
import type { AuthUser } from './auth-user.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

const ISSUER = 'https://keycloak.test/realms/mappick';
const USER_ID = 'b6f1c7e2-0000-4000-8000-000000000001';
const STEAM64_ID = '76561198034202275';

/**
 * The tests act as Keycloak: they make their own RSA key pair, sign tokens with the
 * private key, and give the guard only the public key (like Keycloak's JWKS endpoint).
 */
let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey; // a key Keycloak never published
let keySet: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  otherPrivateKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };
  keySet = createLocalJWKSet({ keys: [jwk] });
});

function sign(payload: JWTPayload, opts: { key?: CryptoKey; issuer?: string; expiresIn?: string } = {}) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(opts.issuer ?? ISSUER)
    .setIssuedAt()
    .setExpirationTime(opts.expiresIn ?? '5m')
    .sign(opts.key ?? privateKey);
}

function makeGuard(config: Record<string, string> = {}, isPublic = false) {
  const values: Record<string, string> = { KEYCLOAK_ISSUER: ISSUER, ...config };
  const configService = {
    getOrThrow: (key: string) => {
      if (!(key in values)) throw new Error(`missing ${key}`);
      return values[key];
    },
    get: (key: string) => values[key],
  } as unknown as ConfigService;
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(isPublic) } as unknown as Reflector;
  return new JwtAuthGuard(keySet, reflector, configService);
}

function contextWith(authorization?: string, type = 'http') {
  const request: { headers: Record<string, unknown>; user?: AuthUser } = {
    headers: authorization === undefined ? {} : { authorization },
  };
  const context = {
    getType: () => type,
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  it('accepts a valid Keycloak token and sets request.user from sub and realm roles', async () => {
    const token = await sign({ sub: USER_ID, realm_access: { roles: ['user', 'offline_access'] } });
    const { context, request } = contextWith(`Bearer ${token}`);

    await expect(makeGuard().canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({ userId: USER_ID, roles: ['user', 'offline_access'], steam64Id: null });
  });

  describe('steam64_id claim', () => {
    it('present and valid → request.user.steam64Id', async () => {
      const { context, request } = contextWith(`Bearer ${await sign({ sub: USER_ID, steam64_id: STEAM64_ID })}`);

      await expect(makeGuard().canActivate(context)).resolves.toBe(true);
      expect(request.user?.steam64Id).toBe(STEAM64_ID);
    });

    it('missing (no Steam ID linked yet) → null, the request is still allowed', async () => {
      const { context, request } = contextWith(`Bearer ${await sign({ sub: USER_ID })}`);

      await expect(makeGuard().canActivate(context)).resolves.toBe(true);
      expect(request.user?.steam64Id).toBeNull();
    });

    it.each([
      ['too short', '7656119803420227'],
      ['too long', '765611980342022750'],
      ['not digits', '7656119803420227x'],
      ['wrong prefix (not an individual account)', '12345678901234567'],
      ['a number instead of a string', 76561198034202275],
      ['empty string', ''],
      ['an object', { id: STEAM64_ID }],
      ['surrounded by whitespace', ` ${STEAM64_ID} `],
    ])('malformed (%s) → null', async (_, claim) => {
      const { context, request } = contextWith(`Bearer ${await sign({ sub: USER_ID, steam64_id: claim })}`);

      await expect(makeGuard().canActivate(context)).resolves.toBe(true);
      expect(request.user?.steam64Id).toBeNull();
    });
  });

  it('roles default to [] when the token has none', async () => {
    const { context, request } = contextWith(`Bearer ${await sign({ sub: USER_ID })}`);

    await makeGuard().canActivate(context);
    expect(request.user?.roles).toEqual([]);
  });

  it('lets @Public() routes through without a token', async () => {
    const { context } = contextWith(undefined);
    await expect(makeGuard({}, true).canActivate(context)).resolves.toBe(true);
  });

  it('lets RabbitMQ message handlers through (no HTTP request or token there)', async () => {
    const context = { getType: () => 'rmq' } as unknown as ExecutionContext;
    await expect(makeGuard().canActivate(context)).resolves.toBe(true);
  });

  it('still requires a token in any other non-HTTP context (fails closed)', async () => {
    const { context } = contextWith(undefined, 'ws');
    await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails fast when KEYCLOAK_ISSUER is not configured', () => {
    const configService = {
      getOrThrow: () => {
        throw new Error('missing KEYCLOAK_ISSUER');
      },
      get: () => undefined,
    } as unknown as ConfigService;
    expect(() => new JwtAuthGuard(keySet, {} as Reflector, configService)).toThrow('KEYCLOAK_ISSUER');
  });

  describe('401', () => {
    it.each([
      ['no Authorization header', undefined],
      ['empty header', ''],
      ['not a Bearer token', 'Basic dXNlcjpwYXNz'],
      ['Bearer without a token', 'Bearer'],
      ['garbage token', 'Bearer not.a.jwt'],
    ])('%s', async (_, header) => {
      const { context } = contextWith(header);
      await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('token signed by a key Keycloak never published', async () => {
      const { context } = contextWith(`Bearer ${await sign({ sub: USER_ID }, { key: otherPrivateKey })}`);
      await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('expired token', async () => {
      const { context } = contextWith(`Bearer ${await sign({ sub: USER_ID }, { expiresIn: '-1m' })}`);
      await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('token from another issuer (other realm or server)', async () => {
      const token = await sign({ sub: USER_ID }, { issuer: 'https://keycloak.test/realms/infra' });
      const { context } = contextWith(`Bearer ${token}`);
      await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('token without a subject', async () => {
      const { context } = contextWith(`Bearer ${await sign({})}`);
      await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('HMAC token (alg HS256) is never accepted', async () => {
      const token = await new SignJWT({ sub: USER_ID })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(ISSUER)
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode('a-shared-secret-that-is-long-enough-for-hs256'));
      const { context } = contextWith(`Bearer ${token}`);
      await expect(makeGuard().canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('audience (KEYCLOAK_AUDIENCE)', () => {
    it('accepts a token whose aud contains the configured audience', async () => {
      const { context } = contextWith(`Bearer ${await sign({ sub: USER_ID, aud: ['account', 'mappick-api'] })}`);
      await expect(makeGuard({ KEYCLOAK_AUDIENCE: 'mappick-api' }).canActivate(context)).resolves.toBe(true);
    });

    it('rejects a token for another audience', async () => {
      const { context } = contextWith(`Bearer ${await sign({ sub: USER_ID, aud: 'account' })}`);
      await expect(makeGuard({ KEYCLOAK_AUDIENCE: 'mappick-api' }).canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });
});
