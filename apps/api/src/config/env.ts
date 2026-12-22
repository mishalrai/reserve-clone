import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

/** `.env` files write an unset value as `NAME=`; treat that as absent. */
const optional = <T extends z.ZodTypeAny>(inner: T) => z.preprocess((v) => (v === '' ? undefined : v), inner.optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    DATABASE_URL: z.string().min(1),
    WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
    JWT_ACCESS_SECRET: z.string().min(32),
    DATA_ENCRYPTION_KEY: z.string().min(32),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    WORKER_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
    RATE_LIMIT_DISABLED: bool,
    /** Default: debug in development, info on staging and production, silent under test. */
    LOG_LEVEL: optional(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])),
    /** Debugging aid: include (redacted) request bodies in request logs. Refused in production. */
    LOG_REQUEST_BODIES: bool,

    EMAIL_DRIVER: z.enum(['log', 'smtp']).default('log'),
    SMTP_URL: z.string().optional(),
    EMAIL_FROM: z.string().default('Sawari <no-reply@example.test>'),
    SMS_DRIVER: z.enum(['log', 'http']).default('log'),
    SMS_HTTP_URL: z.string().optional(),
    SMS_HTTP_TOKEN: z.string().optional(),
    SMS_SENDER: z.string().optional(),

    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./storage'),
    /** Any S3-compatible store. Leave the endpoint empty for AWS itself. */
    S3_ENDPOINT: optional(z.string().url()),
    S3_REGION: optional(z.string().min(1)),
    S3_BUCKET: optional(z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'not a valid bucket name')),
    S3_ACCESS_KEY_ID: optional(z.string().min(1)),
    S3_SECRET_ACCESS_KEY: optional(z.string().min(1)),
    /** Path-style addressing (endpoint/bucket/key), which MinIO and most self-hosted stores need. Default: on when S3_ENDPOINT is set. */
    S3_FORCE_PATH_STYLE: optional(z.enum(['true', 'false'])),
    /** Server-side encryption header sent with every upload: AES256, aws:kms, or none for stores that reject the header. */
    S3_SERVER_SIDE_ENCRYPTION: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['AES256', 'aws:kms', 'none']).default('AES256')),
    /** Optional with aws:kms; without it the bucket's default KMS key is used. */
    S3_KMS_KEY_ID: optional(z.string().min(1)),

    GOOGLE_CLIENT_ID: z.string().optional(),

    CONNECTIPS_ENABLED: bool,
    CONNECTIPS_BASE_URL: z.string().url().default('https://uat.connectips.com'),
    CONNECTIPS_MERCHANT_ID: z.string().optional(),
    CONNECTIPS_APP_ID: z.string().optional(),
    CONNECTIPS_APP_NAME: z.string().optional(),
    CONNECTIPS_APP_PASSWORD: z.string().optional(),
    CONNECTIPS_PRIVATE_KEY_PATH: z.string().optional(),
    PAYMENT_SIMULATOR: bool,
  })
  .superRefine((env, ctx) => {
    const live = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.NODE_ENV === 'production') {
      // Development drivers stand in for real providers and must never run in production.
      if (env.PAYMENT_SIMULATOR) fail('PAYMENT_SIMULATOR', 'the payment simulator cannot run in production');
      if (env.EMAIL_DRIVER === 'log') fail('EMAIL_DRIVER', 'the log driver cannot run in production');
      if (env.SMS_DRIVER === 'log') fail('SMS_DRIVER', 'the log driver cannot run in production');
      if (env.RATE_LIMIT_DISABLED) fail('RATE_LIMIT_DISABLED', 'rate limiting cannot be disabled in production');
      if (env.LOG_REQUEST_BODIES) fail('LOG_REQUEST_BODIES', 'request bodies cannot be logged in production');
    }
    if (live && !env.WEB_ORIGIN.startsWith('https://')) fail('WEB_ORIGIN', 'must be https outside development');
    if (env.EMAIL_DRIVER === 'smtp' && !env.SMTP_URL) fail('SMTP_URL', 'required when EMAIL_DRIVER=smtp');
    if (env.SMS_DRIVER === 'http' && (!env.SMS_HTTP_URL || !env.SMS_HTTP_TOKEN))
      fail('SMS_HTTP_URL', 'SMS_HTTP_URL and SMS_HTTP_TOKEN are required when SMS_DRIVER=http');
    if (env.STORAGE_DRIVER === 's3') {
      for (const k of ['S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
        if (!env[k]) fail(k, 'required when STORAGE_DRIVER=s3');
      }
      if (live && env.S3_ENDPOINT && !env.S3_ENDPOINT.startsWith('https://')) fail('S3_ENDPOINT', 'must be https outside development');
      if (env.S3_KMS_KEY_ID && env.S3_SERVER_SIDE_ENCRYPTION !== 'aws:kms') fail('S3_KMS_KEY_ID', 'only used when S3_SERVER_SIDE_ENCRYPTION=aws:kms');
    }
    if (env.CONNECTIPS_ENABLED) {
      for (const k of [
        'CONNECTIPS_MERCHANT_ID',
        'CONNECTIPS_APP_ID',
        'CONNECTIPS_APP_NAME',
        'CONNECTIPS_APP_PASSWORD',
        'CONNECTIPS_PRIVATE_KEY_PATH',
      ] as const) {
        if (!env[k]) fail(k, 'required when CONNECTIPS_ENABLED=true');
      }
    }
  });

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
