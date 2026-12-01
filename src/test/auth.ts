import { issueToken } from '../services/auth.service.ts';

/**
 * The Authorization header a request must carry to speak as `userId`.
 *
 * Tokens are minted through the same service the API verifies with, so the
 * suites exercise the real signature path. Forging one by hand — a tampered
 * payload, `alg: none`, an expired claim — is the subject of
 * src/services/__tests__/auth.service.test.ts, not a shortcut used here.
 */
export function bearer(userId: string): string {
  return `Bearer ${issueToken(userId).token}`;
}
