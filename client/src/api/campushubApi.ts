import { authorizationFor, forgetSession } from './session';
import type {
  ErrorResponse,
  Reservation,
  ReservationCreate,
  Resource,
} from '@contract';

const BASE_URL = '/api/v1';

/**
 * An error the backend reported, carrying the contract's { code, message }
 * so components can react to a specific case such as DOUBLE_BOOKING.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }
}

/**
 * Turns anything thrown by this module into text a user can read. Every
 * component used to repeat this instanceof check with its own wording.
 */
export function describeApiError(caught: unknown, fallback: string): string {
  if (!(caught instanceof ApiError)) {
    return fallback;
  }
  return caught.isConflict
    ? `${caught.message} (${caught.code})`
    : caught.message;
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ErrorResponse).code === 'string' &&
    typeof (value as ErrorResponse).message === 'string'
  );
}

/**
 * Sends one request. `asUser` makes it an authenticated one: the token is
 * fetched and cached by session.ts, and a 401 is retried once with a fresh
 * one, because an expired token is the expected outcome of leaving a tab
 * open, not an error the student should have to read.
 */
async function send(
  path: string,
  init: RequestInit | undefined,
  asUser: string | undefined,
  retryOn401: boolean,
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (asUser !== undefined) {
    headers['Authorization'] = await authorizationFor(asUser);
  }

  const response = await fetch(`${BASE_URL}${path}`, { ...init, headers });

  if (response.status === 401 && asUser !== undefined && retryOn401) {
    forgetSession();
    return send(path, init, asUser, false);
  }

  return response;
}

async function request<T>(
  path: string,
  init?: RequestInit,
  asUser?: string,
): Promise<T> {
  let response: Response;

  try {
    response = await send(path, init, asUser, true);
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not reach the server. Is the backend running on port 3000?',
    );
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    if (isErrorResponse(body)) {
      throw new ApiError(response.status, body.code, body.message);
    }
    throw new ApiError(
      response.status,
      'UNKNOWN_ERROR',
      `Request failed with status ${String(response.status)}.`,
    );
  }

  return body as T;
}

export function fetchResources(type?: string): Promise<Resource[]> {
  const query = type === undefined ? '' : `?type=${encodeURIComponent(type)}`;
  return request<Resource[]>(`/resources${query}`);
}

export function createReservation(
  payload: ReservationCreate,
): Promise<Reservation> {
  return request<Reservation>(
    '/reservations',
    { method: 'POST', body: JSON.stringify(payload) },
    payload.userId,
  );
}

export function fetchUserReservations(userId: string): Promise<Reservation[]> {
  return request<Reservation[]>(
    `/reservations/user/${encodeURIComponent(userId)}`,
    undefined,
    userId,
  );
}

/** `userId` is the student the request is made as, not a field in the body. */
export function cancelReservation(
  reservationId: string,
  userId: string,
): Promise<Reservation> {
  return request<Reservation>(
    `/reservations/${encodeURIComponent(reservationId)}/cancel`,
    { method: 'PATCH' },
    userId,
  );
}
