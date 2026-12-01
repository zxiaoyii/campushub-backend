import type { Request, Response } from 'express';
import {
  cancelReservation,
  confirmReservation,
  createReservation,
  listActiveReservationsForUser,
} from '../services/reservation.service.ts';
import {
  UnauthenticatedError,
  ValidationError,
} from '../types/domain-error.ts';
import type { Reservation, ReservationCreate } from '../../shared/contract.ts';

/** Fields the contract allows in a ReservationCreate body. */
const ALLOWED_FIELDS = ['resourceId', 'userId', 'startTime', 'endTime'];

/**
 * ISO 8601 date-time, matching `format: date-time` in the contract. Date.parse
 * alone is too permissive — it accepts "2026-10-01" and other shapes the
 * contract does not — so the string is pattern-checked first.
 *
 * The optional fractional seconds are removed before the match rather than
 * expressed inside it. Folding them in needs a nested quantifier whose length
 * the caller chooses, which is backtracking fuel; both patterns here are
 * bounded and anchored, so matching stays linear in the length of the input.
 * The cap of nine digits is nanosecond precision — more than the contract's
 * `format: date-time` has any use for.
 */
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_FRACTIONAL_SECONDS = /\.\d{1,9}(?=Z|[+-])/;

function requireString(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError(`${field} must be a non-empty string.`);
  }
  return value;
}

function requireIsoDateTime(
  body: Record<string, unknown>,
  field: string,
): string {
  const value = requireString(body, field);
  const withoutFraction = value.replace(ISO_FRACTIONAL_SECONDS, '');
  if (!ISO_DATE_TIME.test(withoutFraction) || Number.isNaN(Date.parse(value))) {
    throw new ValidationError(
      `${field} must be an ISO 8601 date-time string, for example 2026-10-01T10:00:00Z.`,
    );
  }
  return value;
}

/** Validates the request body against components/schemas/ReservationCreate. */
function parseReservationCreate(payload: unknown): ReservationCreate {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const body = payload as Record<string, unknown>;

  // additionalProperties: false in the contract.
  const unknownField = Object.keys(body).find(
    (key: string): boolean => !ALLOWED_FIELDS.includes(key),
  );
  if (unknownField !== undefined) {
    throw new ValidationError(`Unexpected property "${unknownField}".`);
  }

  // Only the payload shape is checked here. Whether the window itself makes
  // sense is a domain rule and belongs to the service (AGENTS.md §3).
  return {
    resourceId: requireString(body, 'resourceId'),
    userId: requireString(body, 'userId'),
    startTime: requireIsoDateTime(body, 'startTime'),
    endTime: requireIsoDateTime(body, 'endTime'),
  };
}

/**
 * The caller, as src/middleware/auth.ts verified them. Read from the request
 * rather than from the payload: a body field is a claim, `req.auth` is a
 * signature that was checked.
 */
function callerId(req: Request): string {
  if (req.auth === undefined) {
    throw new UnauthenticatedError(
      'An Authorization: Bearer <token> header is required.',
    );
  }
  return req.auth.userId;
}

export async function handleCreateReservation(
  req: Request,
  res: Response<Reservation>,
): Promise<void> {
  const input: ReservationCreate = parseReservationCreate(req.body);
  res.status(201).json(await createReservation(input));
}

export async function handleListUserReservations(
  req: Request<{ userId: string }>,
  res: Response<Reservation[]>,
): Promise<void> {
  const { userId } = req.params;
  if (userId.trim() === '') {
    throw new ValidationError('userId must be a non-empty string.');
  }
  res.status(200).json(await listActiveReservationsForUser(userId));
}

export async function handleCancelReservation(
  req: Request<{ reservationId: string }>,
  res: Response<Reservation>,
): Promise<void> {
  res
    .status(200)
    .json(await cancelReservation(req.params.reservationId, callerId(req)));
}

export async function handleConfirmReservation(
  req: Request<{ reservationId: string }>,
  res: Response<Reservation>,
): Promise<void> {
  res
    .status(200)
    .json(await confirmReservation(req.params.reservationId, callerId(req)));
}
