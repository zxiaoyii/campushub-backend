import type { NextFunction, Request, Response } from 'express';
import { ValidationError } from '../types/domain-error.ts';

/**
 * Rejects request payloads that carry MongoDB operators or prototype keys
 * (OWASP A03, Injection).
 *
 * The controllers already type-check every value they read, so
 * `{"userId": {"$ne": null}}` is answered with a 400 today. This middleware
 * makes that a property of the edge rather than a habit of four functions: an
 * endpoint added later cannot reintroduce the hole by passing a parsed body
 * straight into a query. It is the only check in the application that looks
 * at keys instead of values.
 *
 * Offending requests are refused, not silently stripped. Removing `$gt` from
 * a filter and running what is left answers a question the caller did not
 * ask; `docs/openapi.yaml` documents no shape in which these keys are valid,
 * so the request is malformed and says so.
 */
/**
 * `$` anywhere in a key, not only at the front. Express 5 parses query strings
 * with the simple parser, so `?type[$ne]=ROOM` arrives as the single flat key
 * `type[$ne]` rather than a nested object — a prefix test would walk straight
 * past it, and would again do nothing the day the parser is switched to the
 * extended one. No field in docs/openapi.yaml contains a `$`.
 */
const OPERATOR_MARKER = '$';
const PROTOTYPE_KEYS: readonly string[] = [
  '__proto__',
  'constructor',
  'prototype',
];

/** Bounded so a deeply nested body cannot turn the walk into the attack. */
const MAX_DEPTH = 10;

function isForbiddenKey(key: string): boolean {
  return (
    key.includes(OPERATOR_MARKER) ||
    key.includes('.') ||
    PROTOTYPE_KEYS.includes(key)
  );
}

function refuse(key: string): never {
  throw new ValidationError(
    `Property "${key}" is not allowed: keys may not contain "$" or "." or name a prototype.`,
  );
}

function assertClean(value: unknown, depth: number): void {
  if (depth > MAX_DEPTH) {
    throw new ValidationError('Request payload is nested too deeply.');
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      assertClean(entry, depth + 1);
    }
    return;
  }

  if (typeof value !== 'object' || value === null) {
    return;
  }

  // getOwnPropertyNames, not Object.keys: JSON.parse puts "__proto__" on the
  // object as a real own property, and a for-in or a keys() walk skips it.
  for (const key of Object.getOwnPropertyNames(value)) {
    if (isForbiddenKey(key)) {
      refuse(key);
    }
    assertClean((value as Record<string, unknown>)[key], depth + 1);
  }
}

/**
 * Mounted before the routers, so it covers every endpoint including any added
 * after this file was written.
 */
export function rejectInjectedOperators(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  assertClean(req.body, 0);
  // Not req.params: its keys are the ones this application names in its route
  // patterns, and its values are always strings, so there is nothing an
  // operator could be smuggled in as.
  assertClean(req.query, 0);
  next();
}
