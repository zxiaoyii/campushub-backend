import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../services/auth.service.ts';
import { ForbiddenError, UnauthenticatedError } from '../types/domain-error.ts';
import type { AuthenticatedUser } from '../types/auth.ts';

/**
 * Authentication and identity-level authorization for the reservation
 * endpoints (OWASP A01, Broken Access Control).
 *
 * Three checks, in order:
 *
 * 1. `requireAuth` — the request carries a bearer token this server signed,
 *    and `req.auth` is who it speaks for. Nothing else in the application may
 *    set that property.
 * 2. `requireSelfInPath` / `requireSelfInBody` — the student id the request
 *    names is the caller's own, so a token cannot be used to read or book
 *    under someone else's id.
 * 3. Object-level ownership — "is this reservation yours?" — is enforced in
 *    `src/services/reservation.service.ts`, where the row is already loaded.
 *    Checking it here would mean a second read, and a window between the check
 *    and the update in which the row can change. The service refuses with the
 *    same ForbiddenError, so the HTTP answer is identical either way.
 */
const BEARER_SCHEME = /^Bearer (\S{1,4096})$/;

export function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const header = req.get('authorization');
  const match = header === undefined ? null : BEARER_SCHEME.exec(header);

  if (match === null) {
    throw new UnauthenticatedError(
      'An Authorization: Bearer <token> header is required.',
    );
  }

  req.auth = verifyToken(match[1] ?? '');
  next();
}

/** The caller behind a request that has passed `requireAuth`. */
export function authenticatedUser(req: Request): AuthenticatedUser {
  if (req.auth === undefined) {
    throw new UnauthenticatedError(
      'An Authorization: Bearer <token> header is required.',
    );
  }
  return req.auth;
}

/**
 * Refuses a request that names a student other than the caller.
 *
 * A value that is no identity at all — missing, not a string, blank — is a
 * malformed request rather than someone else's, and is left to the controller
 * to answer with a 400 against the contract's schema. Nothing reaches a query
 * either way: the controller rejects it before the service is called.
 */
function refuseOtherIdentity(claimed: unknown, caller: string): void {
  if (typeof claimed !== 'string' || claimed.trim() === '') {
    return;
  }
  if (claimed.trim() !== caller) {
    throw new ForbiddenError(
      'A reservation can only be read or created for the authenticated student.',
    );
  }
}

/** Guards `/reservations/user/:userId`. */
export function requireSelfInPath(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  refuseOtherIdentity(req.params['userId'], authenticatedUser(req).userId);
  next();
}

/**
 * Guards the create body. The contract carries `userId` in the payload, so it
 * is checked rather than trusted; a request that books in another student's
 * name is refused instead of being silently rewritten.
 */
export function requireSelfInBody(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const body: unknown = req.body;
  const claimed =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>)['userId']
      : undefined;

  refuseOtherIdentity(claimed, authenticatedUser(req).userId);
  next();
}
