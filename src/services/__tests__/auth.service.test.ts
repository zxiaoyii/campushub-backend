import { createHmac } from 'node:crypto';
import { issueToken, verifyToken } from '../auth.service.ts';
import { appConfig } from '../../config/env.ts';

/**
 * Forges a token the way an attacker would: with whatever header and claims
 * they like, signed with a key they choose. The suite uses the server's own
 * key only where the point is that a *valid* signature is still not enough.
 */
function forge(
  header: object,
  claims: object,
  key: string = appConfig.jwtSecret,
): string {
  const encode = (value: object): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const signingInput = `${encode(header)}.${encode(claims)}`;
  const signature = createHmac('sha256', key)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

const NOW = (): number => Math.floor(Date.now() / 1000);
const HS256 = { alg: 'HS256', typ: 'JWT' };

describe('issueToken', () => {
  it('names the student and reports the lifetime', (): void => {
    const issued = issueToken('user-456');

    expect(issued.userId).toBe('user-456');
    expect(issued.expiresInSeconds).toBe(appConfig.jwtTtlSeconds);
    expect(issued.token.split('.')).toHaveLength(3);
  });

  it('trims the student id it signs', (): void => {
    expect(verifyToken(issueToken('  user-456  ').token)).toEqual({
      userId: 'user-456',
    });
  });

  it('refuses to issue a token for a blank id', (): void => {
    expect(() => issueToken('   ')).toThrow(
      expect.objectContaining({ statusCode: 401 }) as Error,
    );
  });

  it('issues a distinct token each time', (): void => {
    expect(issueToken('user-456').token).not.toBe(issueToken('user-456').token);
  });
});

describe('verifyToken', () => {
  it('accepts a token this server issued', (): void => {
    expect(verifyToken(issueToken('user-456').token)).toEqual({
      userId: 'user-456',
    });
  });

  const rejected: ReadonlyArray<readonly [string, string]> = [
    ['an empty string', ''],
    ['a token with too few segments', 'header.claims'],
    ['a token with too many segments', 'a.b.c.d'],
    ['a signature that does not match', `${issueToken('user-456').token}x`],
    [
      'a payload edited after signing',
      ((): string => {
        const [header, , signature] = issueToken('user-456').token.split('.');
        const claims = Buffer.from(
          JSON.stringify({ sub: 'user-789', jti: 'x', iat: 1, exp: 2 ** 31 }),
          'utf8',
        ).toString('base64url');
        return `${String(header)}.${claims}.${String(signature)}`;
      })(),
    ],
    [
      'a signature made with another key',
      forge(
        HS256,
        { sub: 'user-789', jti: 'x', iat: NOW(), exp: NOW() + 60 },
        'not-the-servers-key',
      ),
    ],
    [
      'alg: none',
      forge(
        { alg: 'none', typ: 'JWT' },
        {
          sub: 'user-789',
          jti: 'x',
          iat: NOW(),
          exp: NOW() + 60,
        },
      ),
    ],
    [
      'an expired token',
      forge(HS256, {
        sub: 'user-456',
        jti: 'x',
        iat: NOW() - 120,
        exp: NOW() - 60,
      }),
    ],
    ['claims that are not an object', forge(HS256, ['user-456'])],
    [
      'a blank subject',
      forge(HS256, { sub: '  ', jti: 'x', iat: NOW(), exp: NOW() + 60 }),
    ],
    [
      'a missing expiry',
      forge(HS256, { sub: 'user-456', jti: 'x', iat: NOW() }),
    ],
  ];

  it.each(rejected)('rejects %s', (_label, token): void => {
    expect(() => verifyToken(token)).toThrow(
      expect.objectContaining({
        statusCode: 401,
        code: 'UNAUTHENTICATED',
      }) as Error,
    );
  });

  // Every rejection reads the same, so a forger cannot use the message to
  // learn which part of the token gave them away.
  it('says the same thing however the token is wrong', (): void => {
    const messages = rejected.map(([, token]): string => {
      try {
        verifyToken(token);
        return 'accepted';
      } catch (error: unknown) {
        return error instanceof Error ? error.message : String(error);
      }
    });

    expect(new Set(messages).size).toBe(1);
  });
});
