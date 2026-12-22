import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Params } from 'nestjs-pino';
import type { DestinationStream, LevelWithSilent } from 'pino';
import type { Env } from '../config/env';

export const REQUEST_ID_HEADER = 'x-request-id';

/** Where log lines go. Unset in the running service (standard output); tests supply a stream to read them back. */
export const LOG_STREAM = Symbol('LOG_STREAM');

const REDACTED = '[redacted]';

/**
 * Field names whose values never belong in a log: passwords, tokens, one-time codes, secrets,
 * keys and the headers that carry credentials. Deliberately broad ("code" also hides a promo
 * code): a log that says too little is an inconvenience, one that says too much is an incident.
 */
const SENSITIVE_NAME = /pass(word|phrase)?|pwd|token|secret|code|otp|pin$|credential|authori[sz]ation|cookie|signature|private|api[-_]?key|session/i;

export const isSensitiveName = (name: string): boolean => SENSITIVE_NAME.test(name);

/** A copy that is safe to log: sensitive fields are replaced at any depth; size and depth are bounded. */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return typeof value === 'string' && value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (Buffer.isBuffer(value)) return `[${value.length} bytes]`;
  if (depth >= 6) return '[nested]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactSecrets(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = isSensitiveName(k) ? REDACTED : redactSecrets(v, depth + 1);
  return out;
}

/**
 * Query parameters whose values are safe to keep in logs: paging, sorting, enumerations, dates
 * and record ids. Everything else (free-text search, emails, phone numbers, tokens, anything
 * not listed) is logged by name only, because search boxes are where personal data ends up.
 */
const LOGGABLE_QUERY = new Set(['page', 'pageSize', 'limit', 'sort', 'status', 'service', 'type', 'method', 'format', 'engine', 'from', 'to', 'date', 'pickupAt', 'returnAt', 'reconciled', 'unread', 'includeCancelled', 'popular', 'approve']);
const isLoggableQuery = (name: string): boolean => !isSensitiveName(name) && (LOGGABLE_QUERY.has(name) || /Id$/.test(name) || name === 'exclude');

/** The path as requested; query values are kept only for parameters known to be harmless. */
export function redactUrl(url: string): string {
  const q = url.indexOf('?');
  if (q < 0) return url;
  const query = url
    .slice(q + 1)
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      const name = eq < 0 ? pair : pair.slice(0, eq);
      let decoded = name;
      try {
        decoded = decodeURIComponent(name);
      } catch {
        // Not valid percent-encoding: judge the raw name.
      }
      return eq >= 0 && !isLoggableQuery(decoded) ? `${name}=${REDACTED}` : pair;
    })
    .join('&');
  return `${url.slice(0, q)}?${query}`;
}

/** A URL from a header (Referer, Location) with its query string and fragment removed. */
export function stripQuery(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(/[?#].*$/, '') : value;
}

const INBOUND_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/**
 * The caller's id when it sent a sane one (so a trace started at the proxy or the web app
 * carries through), otherwise a fresh one. Anything else — too long, odd characters, repeated
 * headers — is ignored rather than written into our logs and echoed back.
 */
export function requestIdFor(header: unknown): string {
  return typeof header === 'string' && INBOUND_ID.test(header) ? header : randomUUID();
}

export function defaultLogLevel(nodeEnv: Env['NODE_ENV']): LevelWithSilent {
  if (nodeEnv === 'test') return 'silent';
  return nodeEnv === 'development' ? 'debug' : 'info';
}

const prettyAvailable = (): boolean => {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
};

type Req = IncomingMessage & { body?: unknown };

const REQUEST_HEADERS = ['host', 'user-agent', 'content-type', 'content-length', 'origin', 'referer', 'x-forwarded-for', 'x-forwarded-proto'];
const RESPONSE_HEADERS = ['content-type', 'content-length', 'location', 'cache-control', 'retry-after'];

/** The listed headers as they are; credential headers only as a marker that one was sent. */
function pickHeaders(headers: Record<string, unknown> | undefined, keep: string[], credentials: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!headers) return out;
  for (const name of keep) {
    if (headers[name] === undefined) continue;
    // These two carry whole URLs, whose query strings can hold anything the page or redirect did.
    out[name] = name === 'referer' || name === 'location' ? stripQuery(headers[name]) : redactSecrets(headers[name]);
  }
  for (const name of credentials) if (headers[name] !== undefined) out[name] = REDACTED;
  return out;
}

/** JSON lines everywhere except development, where they are made readable. */
export function loggerParams(env: Env, stream?: DestinationStream): Params {
  const options: Exclude<Params['pinoHttp'], DestinationStream | unknown[] | undefined> = {
    level: env.LOG_LEVEL ?? defaultLogLevel(env.NODE_ENV),
    genReqId: (req: IncomingMessage, res: ServerResponse) => {
      const id = requestIdFor(req.headers[REQUEST_ID_HEADER]);
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customAttributeKeys: { reqId: 'requestId' },
    // Lines written while a request is handled carry its id, not a copy of the request.
    quietReqLogger: true,
    // Last line of defence: whatever a serializer lets through, these paths are blanked.
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["set-cookie"]',
        'req.headers["proxy-authorization"]',
        'req.headers["x-api-key"]',
        'res.headers["set-cookie"]',
        'res.headers.authorization',
        'headers.authorization',
        'headers.cookie',
        'headers["set-cookie"]',
        'req.body.password',
        'req.body.currentPassword',
        'req.body.newPassword',
        'req.body.token',
        'req.body.idToken',
        'req.body.code',
        'req.body.stepUpCode',
        'req.body.secret',
      ],
      censor: REDACTED,
    },
    serializers: {
      // Headers are picked from a short list rather than filtered: a header nobody thought of is
      // left out, not logged. Request bodies are not logged unless LOG_REQUEST_BODIES asks for
      // them, and then only redacted.
      req: (req: { id?: unknown; method?: string; url?: string; headers?: Record<string, unknown>; remoteAddress?: string; raw?: Req }) => ({
        id: req.id,
        method: req.method,
        url: typeof req.url === 'string' ? redactUrl(req.url) : req.url,
        headers: pickHeaders(req.headers, REQUEST_HEADERS, ['authorization', 'cookie']),
        remoteAddress: req.remoteAddress,
        ...(env.LOG_REQUEST_BODIES && req.raw?.body !== undefined ? { body: redactSecrets(req.raw.body) } : {}),
      }),
      res: (res: { statusCode?: number; headers?: Record<string, unknown> }) => ({
        statusCode: res.statusCode,
        headers: pickHeaders(res.headers, RESPONSE_HEADERS, ['set-cookie']),
      }),
    },
    customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    // Probes arrive every few seconds and say nothing.
    autoLogging: { ignore: (req: IncomingMessage) => (req.url ?? '').startsWith('/api/v1/health/') },
    ...(env.NODE_ENV === 'development' && !stream && prettyAvailable()
      ? { transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' } } }
      : {}),
  };
  return { pinoHttp: stream ? [options, stream] : options };
}
