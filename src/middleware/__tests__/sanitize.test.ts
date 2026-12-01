import request from 'supertest';
import { createApp } from '../../app.ts';
import { bearer } from '../../test/auth.ts';
import { seedResource } from '../../test/factories.ts';
import { jsonBody } from '../../test/http.ts';
import type { ErrorResponse, Resource } from '../../../shared/contract.ts';

const app = createApp();
const RESOURCES = '/api/v1/resources';
const RESERVATIONS = '/api/v1/reservations';
const OWNER = 'user-456';

describe('operator keys in a query string', () => {
  // Express 5's simple parser keeps this as the flat key `type[$ne]`, so the
  // request is refused on the character rather than on a nested shape.
  it('refuses ?type[$ne]= rather than running the filter', async (): Promise<void> => {
    await seedResource({ name: 'Study Room 302', type: 'ROOM' });

    const response = await request(app).get(`${RESOURCES}?type[$ne]=ROOM`);

    expect(response.status).toBe(400);
    expect(jsonBody<ErrorResponse>(response).code).toBe('VALIDATION_ERROR');
  });

  it('refuses a dotted key', async (): Promise<void> => {
    const response = await request(app).get(`${RESOURCES}?type.name=ROOM`);

    expect(response.status).toBe(400);
  });

  it('leaves an ordinary filter alone', async (): Promise<void> => {
    await seedResource({ name: 'Study Room 302', type: 'ROOM' });

    const response = await request(app).get(`${RESOURCES}?type=ROOM`);

    expect(response.status).toBe(200);
    expect(jsonBody<Resource[]>(response)).toHaveLength(1);
  });
});

describe('operator and prototype keys in a body', () => {
  const payloads: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
    ['a top-level operator', { $where: 'sleep(1000)' }],
    ['an operator nested in a value', { userId: { $ne: null } }],
    ['an operator inside an array', { userId: [{ $gt: '' }] }],
    ['a dotted path', { 'resource.id': 'x' }],
    ['a prototype key', { constructor: { prototype: {} } }],
  ];

  it.each(payloads)('refuses %s', async (_label, payload): Promise<void> => {
    const response = await request(app)
      .post(RESERVATIONS)
      .set('Authorization', bearer(OWNER))
      .send(payload);

    expect(response.status).toBe(400);
    expect(jsonBody<ErrorResponse>(response).code).toBe('VALIDATION_ERROR');
  });

  // JSON.parse puts "__proto__" on the object as a real own property, which an
  // Object.keys walk would step over.
  it('refuses a __proto__ key', async (): Promise<void> => {
    const response = await request(app)
      .post(RESERVATIONS)
      .set('Authorization', bearer(OWNER))
      .set('Content-Type', 'application/json')
      .send('{"__proto__":{"polluted":true}}');

    expect(response.status).toBe(400);
    expect(jsonBody<ErrorResponse>(response).code).toBe('VALIDATION_ERROR');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('refuses a payload nested past the depth limit', async (): Promise<void> => {
    let payload: Record<string, unknown> = { userId: OWNER };
    for (let level = 0; level < 12; level += 1) {
      payload = { nested: payload };
    }

    const response = await request(app)
      .post(RESERVATIONS)
      .set('Authorization', bearer(OWNER))
      .send(payload);

    expect(response.status).toBe(400);
  });

  it('runs before authentication, so an unauthenticated probe is refused too', async (): Promise<void> => {
    const response = await request(app)
      .post(RESERVATIONS)
      .send({ userId: { $ne: null } });

    expect(response.status).toBe(400);
  });
});
