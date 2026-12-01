import type { Request, Response } from 'express';
import { issueToken } from '../services/auth.service.ts';
import { ValidationError } from '../types/domain-error.ts';
import type { TokenResponse } from '../../shared/contract.ts';

/** Fields the contract allows in a TokenRequest body. */
const ALLOWED_FIELDS = ['userId'];

function parseTokenRequest(payload: unknown): string {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const body = payload as Record<string, unknown>;
  const unknownField = Object.keys(body).find(
    (key: string): boolean => !ALLOWED_FIELDS.includes(key),
  );
  if (unknownField !== undefined) {
    throw new ValidationError(`Unexpected property "${unknownField}".`);
  }

  const userId = body['userId'];
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new ValidationError('userId must be a non-empty string.');
  }
  return userId;
}

export function handleIssueToken(
  req: Request,
  res: Response<TokenResponse>,
): void {
  res.status(201).json(issueToken(parseTokenRequest(req.body)));
}
