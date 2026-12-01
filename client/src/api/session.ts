import type { TokenResponse } from '@contract';

/**
 * The bearer token the reservation endpoints are called with.
 *
 * One token is held at a time, for whichever student id the page is currently
 * acting as, and it is fetched on demand rather than at startup: the student
 * id is a field on the page, so the session follows it. It lives in memory
 * only — not in localStorage, where any script on the origin could read it —
 * so closing the tab ends the session.
 */
const TOKEN_PATH = '/api/v1/auth/token';

interface Session {
  readonly userId: string;
  readonly token: string;
}

let current: Session | null = null;

async function requestToken(userId: string): Promise<Session> {
  const response = await fetch(TOKEN_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });

  if (!response.ok) {
    throw new Error(`The server refused a session for "${userId}".`);
  }

  const issued = (await response.json()) as TokenResponse;
  return { userId: issued.userId, token: issued.token };
}

/** The Authorization header for a request made as `userId`. */
export async function authorizationFor(userId: string): Promise<string> {
  if (current?.userId !== userId) {
    current = await requestToken(userId);
  }
  return `Bearer ${current.token}`;
}

/**
 * Drops the cached token so the next call fetches a new one. Used when the
 * API answers 401: the token has expired, or the server was restarted and
 * signs with a different key.
 */
export function forgetSession(): void {
  current = null;
}
