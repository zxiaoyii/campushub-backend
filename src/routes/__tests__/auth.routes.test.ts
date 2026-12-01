import request from 'supertest';
import { createApp } from '../../app.ts';
import { jsonBody } from '../../test/http.ts';
import type { ErrorResponse, TokenResponse } from '../../../shared/contract.ts';

const app = createApp();
const TOKENS = '/api/v1/auth/token';

describe('POST /api/v1/auth/token', () => {
  it('returns 201 with a token for the student id', async (): Promise<void> => {
    const response = await request(app)
      .post(TOKENS)
      .send({ userId: 'user-456' });

    expect(response.status).toBe(201);
    expect(jsonBody<TokenResponse>(response)).toEqual({
      token: expect.any(String) as string,
      userId: 'user-456',
      expiresInSeconds: expect.any(Number) as number,
    });
  });

  it('is usable on a reservation endpoint', async (): Promise<void> => {
    const issued = await request(app).post(TOKENS).send({ userId: 'user-456' });

    const response = await request(app)
      .get('/api/v1/reservations/user/user-456')
      .set('Authorization', `Bearer ${jsonBody<TokenResponse>(issued).token}`);

    expect(response.status).toBe(200);
  });

  const malformed: ReadonlyArray<readonly [string, object]> = [
    ['a missing userId', {}],
    ['a blank userId', { userId: '   ' }],
    ['a non-string userId', { userId: 42 }],
    ['an unexpected property', { userId: 'user-456', role: 'admin' }],
    ['an array body', []],
  ];

  it.each(malformed)(
    'rejects %s with 400',
    async (_label, payload): Promise<void> => {
      const response = await request(app).post(TOKENS).send(payload);

      expect(response.status).toBe(400);
      expect(jsonBody<ErrorResponse>(response).code).toBe('VALIDATION_ERROR');
    },
  );
});
