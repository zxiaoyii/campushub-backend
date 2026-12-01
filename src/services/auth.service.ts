import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { appConfig } from '../config/env.ts';
import { UnauthenticatedError } from '../types/domain-error.ts';
import type { AuthenticatedUser } from '../types/auth.ts';
import type { TokenResponse } from '../../shared/contract.ts';

/**
 * Bearer tokens: compact JWTs signed with HS256 over the key in
 * `appConfig.jwtSecret`.
 *
 * Verification is the part the API owns and the part that matters: a caller
 * cannot name themselves `user-456` without a signature made with the server's
 * key, which is what stops one student cancelling another's booking by
 * guessing a reservation id. Issuing is a development stand-in for the campus
 * identity provider — it proves nothing about who is asking — and that gap is
 * recorded as the top residual risk in docs/security-audit.md.
 *
 * Written against node:crypto rather than a JWT library: the verifier is
 * thirty lines, and AGENTS.md §2 does not permit adding a dependency for it.
 */
const HEADER = { alg: 'HS256', typ: 'JWT' } as const;

interface TokenClaims {
  readonly sub: string;
  readonly jti: string;
  readonly iat: number;
  readonly exp: number;
}

function encodeSegment(value: object): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function sign(signingInput: string): string {
  return createHmac('sha256', appConfig.jwtSecret)
    .update(signingInput)
    .digest('base64url');
}

/** Mints a token for a student id. The caller decides it is the right one. */
export function issueToken(userId: string): TokenResponse {
  const subject = userId.trim();
  if (subject === '') {
    throw new UnauthenticatedError('A student id is required.');
  }

  const issuedAt = Math.floor(Date.now() / 1000);
  const claims: TokenClaims = {
    sub: subject,
    jti: randomUUID(),
    iat: issuedAt,
    exp: issuedAt + appConfig.jwtTtlSeconds,
  };

  const signingInput = `${encodeSegment(HEADER)}.${encodeSegment(claims)}`;
  return {
    token: `${signingInput}.${sign(signingInput)}`,
    userId: subject,
    expiresInSeconds: appConfig.jwtTtlSeconds,
  };
}

/** Every rejection reads the same, so a forger learns nothing from the reply. */
function reject(): never {
  throw new UnauthenticatedError('The bearer token is missing or invalid.');
}

function parseSegment(segment: string | undefined): unknown {
  if (segment === undefined || segment === '') {
    reject();
  }
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    reject();
  }
}

function hasValidSignature(signingInput: string, presented: string): boolean {
  const expected = Buffer.from(sign(signingInput), 'utf8');
  const actual = Buffer.from(presented, 'utf8');
  // timingSafeEqual throws on a length mismatch, which is itself the answer.
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function readClaims(value: unknown): TokenClaims {
  if (typeof value !== 'object' || value === null) {
    reject();
  }
  const { sub, jti, iat, exp } = value as Record<string, unknown>;
  if (
    typeof sub !== 'string' ||
    sub.trim() === '' ||
    typeof jti !== 'string' ||
    typeof iat !== 'number' ||
    typeof exp !== 'number'
  ) {
    reject();
  }
  return { sub, jti, iat, exp };
}

/**
 * Verifies a token and returns who it speaks for. The algorithm is read from
 * our own expectation, never from the token: trusting its `alg` header is how
 * `alg: none` and HMAC-versus-RSA confusion get in.
 */
export function verifyToken(presented: string): AuthenticatedUser {
  const parts = presented.split('.');
  if (parts.length !== 3) {
    reject();
  }
  const [encodedHeader, encodedClaims, signature] = parts;
  if (
    encodedHeader === undefined ||
    encodedClaims === undefined ||
    signature === undefined
  ) {
    reject();
  }

  if (!hasValidSignature(`${encodedHeader}.${encodedClaims}`, signature)) {
    reject();
  }

  const header = parseSegment(encodedHeader);
  if (
    typeof header !== 'object' ||
    header === null ||
    (header as Record<string, unknown>)['alg'] !== HEADER.alg ||
    (header as Record<string, unknown>)['typ'] !== HEADER.typ
  ) {
    reject();
  }

  const claims = readClaims(parseSegment(encodedClaims));
  if (claims.exp <= Math.floor(Date.now() / 1000)) {
    reject();
  }

  return { userId: claims.sub };
}
