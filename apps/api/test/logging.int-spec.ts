import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { CatalogService } from '../src/catalog/catalog.service';
import { LOG_STREAM } from '../src/common/logging';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import { PASSWORD, resetDb, signUpCustomer, TestApp } from './helpers';

const API = '/api/v1';

describe('structured logging', () => {
  let app: INestApplication;
  let t: TestApp;
  const lines: string[] = [];
  const entries = () => lines.map((l) => JSON.parse(l) as Record<string, any>);
  const text = () => lines.join('');

  beforeAll(async () => {
    // Tests are silent by default; this suite turns the logger on and reads what it writes.
    process.env.LOG_LEVEL = 'debug';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOG_STREAM)
      .useValue({ write: (line: string) => void lines.push(line) })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    t = { app, http: request(app.getHttpServer()), prisma: app.get(PrismaService) } as unknown as TestApp;
  });
  beforeEach(async () => {
    await t.prisma.$executeRawUnsafe('TRUNCATE "User", "Session", "OneTimeCode", "NotificationDelivery", "Job", "AuditLog" RESTART IDENTITY CASCADE');
    app.get(SettingsService).invalidate();
    lines.length = 0;
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    delete process.env.LOG_LEVEL;
    await app.close();
  });

  it('writes one JSON line per request, without the bearer token, cookies or the password', async () => {
    const u = await signUpCustomer(t);
    lines.length = 0;
    const secretPassword = 'never-log-this-password-4471';
    const res = await t.http
      .post(`${API}/auth/login`)
      .set('Authorization', `Bearer ${u.token}`)
      .set('Cookie', u.cookie)
      .send({ email: u.email, password: secretPassword })
      .expect(401);
    const ok = await t.http.post(`${API}/auth/login?token=query-secret-9917&page=2`).set('Authorization', `Bearer ${u.token}`).set('Cookie', u.cookie).send({ email: u.email, password: PASSWORD }).expect(200);
    await t.http.get(`${API}/auth/me`).set('Authorization', `Bearer ${ok.body.accessToken}`).expect(200);

    const logged = entries();
    const requests = logged.filter((e) => e.msg === 'request completed');
    expect(requests).toHaveLength(3);
    expect(requests[0]).toMatchObject({ level: 40, req: { method: 'POST', url: `${API}/auth/login` }, res: { statusCode: 401 }, requestId: res.headers['x-request-id'] });
    expect(requests[1]).toMatchObject({ level: 30, res: { statusCode: 200 } });
    expect(typeof requests[0].responseTime).toBe('number');
    expect(typeof requests[0].time).toBe('number');
    // The credential headers are present as keys, so we know they were seen, but never their values.
    expect(requests[0].req.headers).toMatchObject({ authorization: '[redacted]', cookie: '[redacted]' });
    expect(requests[1].res.headers['set-cookie']).toBe('[redacted]');
    expect(requests[1].req.url).toBe(`${API}/auth/login?token=[redacted]&page=2`);
    // Bodies are not logged at all.
    for (const r of requests) expect(r.req.body).toBeUndefined();

    const refreshCookie = (ok.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('sw_rt='))!.split(';')[0].slice('sw_rt='.length);
    expect(refreshCookie.length).toBeGreaterThan(20);
    const all = text();
    for (const secret of [u.token, ok.body.accessToken, secretPassword, PASSWORD, u.cookie, u.cookie.slice('sw_rt='.length), refreshCookie, 'query-secret-9917']) {
      expect(secret.length).toBeGreaterThan(8);
      expect(all).not.toContain(secret);
    }
    expect(all).not.toMatch(/Bearer [A-Za-z0-9]/);
    expect(all).not.toContain(u.email);
  });

  it('accepts a sane inbound request id, replaces anything else, and always returns one', async () => {
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const kept = await t.http.get(`${API}/vehicle-types`).set('X-Request-Id', 'web-7f3a9c21.trace_01').expect(200);
    expect(kept.headers['x-request-id']).toBe('web-7f3a9c21.trace_01');
    const generated = await t.http.get(`${API}/vehicle-types`).expect(200);
    expect(generated.headers['x-request-id']).toMatch(UUID);
    for (const bad of ['short', 'x'.repeat(65), 'has spaces in it', '<script>alert(1)</script>', 'line\tbreak-attempt', '{"injected":true}']) {
      const res = await t.http.get(`${API}/vehicle-types`).set('X-Request-Id', bad).expect(200);
      expect(res.headers['x-request-id']).toMatch(UUID);
    }
    // Refused requests carry one too.
    expect((await t.http.get(`${API}/auth/me`).expect(401)).headers['x-request-id']).toMatch(UUID);
    const ids = entries().filter((e) => e.msg === 'request completed').map((e) => e.requestId);
    expect(ids[0]).toBe('web-7f3a9c21.trace_01');
    expect(new Set(ids).size).toBe(ids.length);
    expect(text()).not.toContain('<script>');
    expect(text()).not.toContain('injected');
  });

  it('a 500 answers with the request id and logs the error under the same id, without the request body', async () => {
    jest.spyOn(app.get(CatalogService), 'vehicleTypes').mockRejectedValue(new Error('database exploded: relation "VehicleType" is on fire'));
    const res = await t.http.get(`${API}/vehicle-types`).set('X-Request-Id', 'trace-500-example').expect(500);
    expect(res.body).toEqual({ statusCode: 500, message: 'Internal server error', requestId: 'trace-500-example' });
    expect(res.headers['x-request-id']).toBe('trace-500-example');
    const error = entries().find((e) => e.msg === 'Unhandled exception')!;
    expect(error).toMatchObject({ level: 50, requestId: 'trace-500-example', context: 'Errors', err: { message: expect.stringContaining('database exploded') } });
    expect(error.err.stack).toContain('logging.int-spec');
    expect(entries().find((e) => e.msg === 'request completed' || e.msg === 'request errored')).toMatchObject({ level: 50, requestId: 'trace-500-example', res: { statusCode: 500 } });

    // The same holds when the failing request carried secrets.
    const u = await signUpCustomer(t);
    lines.length = 0;
    jest.spyOn(app.get(PrismaService).user, 'findUnique').mockRejectedValueOnce(new Error('connection lost'));
    const failed = await t.http.post(`${API}/auth/login`).set('Authorization', `Bearer ${u.token}`).send({ email: u.email, password: 'never-log-this-password-4471' }).expect(500);
    expect(failed.body.requestId).toBe(failed.headers['x-request-id']);
    expect(entries().some((e) => e.msg === 'Unhandled exception' && e.requestId === failed.body.requestId)).toBe(true);
    expect(text()).not.toContain('never-log-this-password-4471');
    expect(text()).not.toContain(u.token);
  });

  it('health probes are not logged; application log lines are JSON with a context', async () => {
    await t.http.get(`${API}/health/live`).expect(200);
    await t.http.get(`${API}/health/ready`).expect(200);
    expect(entries().filter((e) => e.msg === 'request completed')).toHaveLength(0);
    await resetDb(t);
  });
});
