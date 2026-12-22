import { createServer, IncomingMessage } from 'http';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { loadEnv } from '../config/env';
import { defaultLogLevel, isSensitiveName, loggerParams, redactSecrets, redactUrl, requestIdFor, stripQuery } from './logging';

const BASE = { DATABASE_URL: 'postgresql://x@localhost/x', JWT_ACCESS_SECRET: 'a'.repeat(40), DATA_ENCRYPTION_KEY: 'b'.repeat(40) };

/** A bare server running only the logging middleware, with a body attached as the body parser would. */
function server(env: Record<string, string>, body: unknown) {
  const lines: string[] = [];
  const [options, stream] = loggerParams(loadEnv({ ...BASE, ...env }), { write: (l: string) => void lines.push(l) }).pinoHttp as [object, { write: (l: string) => void }];
  const log = pinoHttp(options, stream);
  const http = createServer((req, res) => {
    (req as IncomingMessage & { body?: unknown }).body = body;
    log(req, res);
    res.setHeader('Set-Cookie', 'sw_rt=refresh-token-value-123456; HttpOnly');
    res.end('ok');
  });
  return { http, lines, entries: () => lines.map((l) => JSON.parse(l)) };
}

describe('logging', () => {
  const BODY = {
    email: 'sita@example.test',
    password: 'hunter2-hunter2',
    newPassword: 'next-password-77',
    code: '123456',
    nested: { refreshToken: 'tok-abcdef', clientSecret: 's3cr3t-value', list: [{ otp: '999111', note: 'fine' }] },
    idToken: 'google-id-token-value',
  };
  const SECRETS = ['hunter2-hunter2', 'next-password-77', '123456', 'tok-abcdef', 's3cr3t-value', '999111', 'google-id-token-value', 'bearer-value-abc', 'refresh-token-value-123456', 'cookie-value-xyz'];

  it('does not log request bodies by default', async () => {
    const s = server({ NODE_ENV: 'staging', WEB_ORIGIN: 'https://staging.example.test' }, BODY);
    await request(s.http).post('/x').set('Authorization', 'Bearer bearer-value-abc').set('Cookie', 'sw_rt=cookie-value-xyz').expect(200);
    const [entry] = s.entries();
    expect(entry.req.body).toBeUndefined();
    expect(entry.req.headers.authorization).toBe('[redacted]');
    expect(entry.req.headers.cookie).toBe('[redacted]');
    expect(entry.res.headers['set-cookie']).toBe('[redacted]');
    for (const secret of [...SECRETS, 'sita@example.test']) expect(s.lines.join('')).not.toContain(secret);
  });

  it('when bodies are switched on, fields named like password, token, code or secret are redacted at any depth', async () => {
    const s = server({ NODE_ENV: 'development', LOG_REQUEST_BODIES: 'true' }, BODY);
    await request(s.http).post('/x').set('Authorization', 'Bearer bearer-value-abc').set('Cookie', 'sw_rt=cookie-value-xyz').expect(200);
    const [entry] = s.entries();
    expect(entry.req.body).toEqual({
      email: 'sita@example.test',
      password: '[redacted]',
      newPassword: '[redacted]',
      code: '[redacted]',
      nested: { refreshToken: '[redacted]', clientSecret: '[redacted]', list: [{ otp: '[redacted]', note: 'fine' }] },
      idToken: '[redacted]',
    });
    for (const secret of SECRETS) expect(s.lines.join('')).not.toContain(secret);
  });

  it('bodies cannot be logged in production', () => {
    const production = { ...BASE, NODE_ENV: 'production', WEB_ORIGIN: 'https://example.test', EMAIL_DRIVER: 'smtp', SMTP_URL: 'smtps://x', SMS_DRIVER: 'http', SMS_HTTP_URL: 'https://x', SMS_HTTP_TOKEN: 'x' };
    expect(() => loadEnv(production)).not.toThrow();
    expect(() => loadEnv({ ...production, LOG_REQUEST_BODIES: 'true' })).toThrow(/LOG_REQUEST_BODIES/);
  });

  it('log level follows the environment and can be overridden', () => {
    expect(defaultLogLevel('test')).toBe('silent');
    expect(defaultLogLevel('development')).toBe('debug');
    expect(defaultLogLevel('staging')).toBe('info');
    expect(defaultLogLevel('production')).toBe('info');
    const level = (env: Record<string, string>) => (loggerParams(loadEnv({ ...BASE, ...env }), { write: () => undefined }).pinoHttp as [{ level: string }])[0].level;
    expect(level({ NODE_ENV: 'test' })).toBe('silent');
    expect(level({ NODE_ENV: 'test', LOG_LEVEL: 'warn' })).toBe('warn');
    expect(() => loadEnv({ ...BASE, LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });

  it('pretty output is for development only', () => {
    const transport = (env: Record<string, string>) => (loggerParams(loadEnv({ ...BASE, ...env })).pinoHttp as { transport?: { target: string } }).transport;
    expect(transport({ NODE_ENV: 'development' })).toMatchObject({ target: 'pino-pretty' });
    expect(transport({ NODE_ENV: 'test' })).toBeUndefined();
    expect(transport({ NODE_ENV: 'staging', WEB_ORIGIN: 'https://staging.example.test' })).toBeUndefined();
  });

  it('recognises sensitive names and leaves ordinary ones alone', () => {
    for (const name of ['password', 'currentPassword', 'Authorization', 'cookie', 'set-cookie', 'token', 'accessToken', 'idToken', 'code', 'stepUpCode', 'secret', 'SMS_HTTP_TOKEN', 'apiKey', 'x-api-key']) expect(isSensitiveName(name)).toBe(true);
    for (const name of ['email', 'fullName', 'pickupAt', 'vehicleId', 'user-agent', 'x-request-id', 'idempotency-key', 'page']) expect(isSensitiveName(name)).toBe(false);
    expect(redactSecrets({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } })).toEqual({ a: { b: { c: { d: { e: { f: '[nested]' } } } } } });
    expect(redactSecrets(Buffer.from('abc'))).toBe('[3 bytes]');
    expect(redactUrl('/a?page=2&token=abc&access%5Ftoken=def&flag')).toBe('/a?page=2&token=[redacted]&access%5Ftoken=[redacted]&flag');
    // Only parameters known to be harmless keep their values: a search box can hold a name, email or phone.
    expect(redactUrl('/admin/bookings?search=sita%40example.test&status=CONFIRMED&pageSize=20')).toBe('/admin/bookings?search=[redacted]&status=CONFIRMED&pageSize=20');
    expect(redactUrl('/x?email=a%40b.c&phone=%2B9779800000000&pickupLocationId=abc&anything=else')).toBe('/x?email=[redacted]&phone=[redacted]&pickupLocationId=abc&anything=[redacted]');
    expect(stripQuery('https://site.test/reset?email=a%40b.c#token=xyz')).toBe('https://site.test/reset');
    expect(stripQuery(undefined)).toBeUndefined();
    expect(redactUrl('/plain')).toBe('/plain');
  });

  it('request ids: sane inbound values are kept, everything else is replaced', () => {
    expect(requestIdFor('abc-12345')).toBe('abc-12345');
    for (const bad of [undefined, '', 'short', 'x'.repeat(65), 'with space 123', ['a-valid-looking-id', 'second'], 'new\nline-12345']) {
      expect(requestIdFor(bad)).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
