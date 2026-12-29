import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose';
import { bearerToken, TokenVerifier } from './token-verifier.js';

const ISSUER = 'https://keycloak.test/realms/mappick';
const USER_ID = 'b6f1c7e2-0000-4000-8000-000000000001';

/** The tests act as Keycloak: they sign with a private key, the verifier only gets the public one. */
let privateKey: CryptoKey;
let keySet: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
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

function makeVerifier(config: Record<string, string> = { KEYCLOAK_ISSUER: ISSUER }) {
  const configService = {
    getOrThrow: (key: string) => {
      if (!(key in config)) throw new Error(`missing ${key}`);
      return config[key];
    },
    get: (key: string) => config[key],
  } as unknown as ConfigService;
  return new TokenVerifier(keySet, configService);
}

describe('TokenVerifier', () => {
  it('valid token → its payload', async () => {
    const payload = await makeVerifier().verify(await sign({ sub: USER_ID, realm_access: { roles: ['user'] } }));
    expect(payload).toEqual(expect.objectContaining({ sub: USER_ID, realm_access: { roles: ['user'] } }));
  });

  it('fails fast when KEYCLOAK_ISSUER is not configured', () => {
    expect(() => makeVerifier({})).toThrow('KEYCLOAK_ISSUER');
  });

  describe('null (never throws)', () => {
    it('garbage', async () => {
      await expect(makeVerifier().verify('not.a.jwt')).resolves.toBeNull();
    });

    it('expired', async () => {
      await expect(makeVerifier().verify(await sign({ sub: USER_ID }, { expiresIn: '-1m' }))).resolves.toBeNull();
    });

    it('wrong issuer', async () => {
      const token = await sign({ sub: USER_ID }, { issuer: 'https://keycloak.test/realms/infra' });
      await expect(makeVerifier().verify(token)).resolves.toBeNull();
    });

    it('signed by a key Keycloak never published', async () => {
      const { privateKey: otherKey } = await generateKeyPair('RS256');
      await expect(makeVerifier().verify(await sign({ sub: USER_ID }, { key: otherKey }))).resolves.toBeNull();
    });

    it('wrong algorithm (HS256)', async () => {
      const token = await new SignJWT({ sub: USER_ID })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(ISSUER)
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode('a-shared-secret-that-is-long-enough-for-hs256'));
      await expect(makeVerifier().verify(token)).resolves.toBeNull();
    });

    it.each([
      ['missing', {}],
      ['empty', { sub: '' }],
    ])('%s sub', async (_, payload) => {
      await expect(makeVerifier().verify(await sign(payload))).resolves.toBeNull();
    });

    it('wrong audience, when KEYCLOAK_AUDIENCE is set', async () => {
      const verifier = makeVerifier({ KEYCLOAK_ISSUER: ISSUER, KEYCLOAK_AUDIENCE: 'mappick-api' });
      await expect(verifier.verify(await sign({ sub: USER_ID, aud: 'account' }))).resolves.toBeNull();
    });
  });

  it('logs the reason but never the token', async () => {
    const debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    try {
      const token = await sign({ sub: USER_ID }, { expiresIn: '-1m' });
      await makeVerifier().verify(token);

      expect(debug).toHaveBeenCalledWith('Rejected token: ERR_JWT_EXPIRED');
      expect(JSON.stringify(debug.mock.calls)).not.toContain(token);
    } finally {
      debug.mockRestore();
    }
  });
});

describe('bearerToken', () => {
  it.each([
    ['Bearer abc', 'abc'],
    ['bearer abc', 'abc'],
    ['Basic abc', null],
    ['Bearer', null],
    ['', null],
    [undefined, null],
  ])('%s → %s', (header, expected) => {
    expect(bearerToken(header)).toBe(expected);
  });
});
