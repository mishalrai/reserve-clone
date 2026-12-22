import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { GoogleIdentity, GoogleVerifier } from '../src/auth/google.verifier';
import { hashPassword } from '../src/auth/password';
import { generateTotpSecret, totp } from '../src/auth/totp';
import { encrypt } from '../src/common/crypto';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';

export const PASSWORD = 'violet-anchor-93-river';

/** Stands in for Google's token endpoint: a token is "valid" when it was registered here. */
export class FakeGoogle {
  readonly tokens = new Map<string, GoogleIdentity>();
  async verify(idToken: string): Promise<GoogleIdentity> {
    const identity = this.tokens.get(idToken);
    if (!identity) throw new Error('bad token');
    return identity;
  }
}

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  jobs: JobsService;
  google: FakeGoogle;
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const google = new FakeGoogle();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GoogleVerifier)
    .useValue(google)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return {
    app,
    http: request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    jobs: app.get(JobsService),
    google,
    close: () => app.close(),
  };
}

export async function resetDb(t: TestApp): Promise<void> {
  const tables = await t.prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((r) => `"${r.tablename}"`).join(', ');
  await t.prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
  t.app.get(SettingsService).invalidate();
}

/** The most recent message sent to a recipient, as captured by the log driver. */
export async function lastMessage(t: TestApp, recipient: string): Promise<string> {
  const row = await t.prisma.notificationDelivery.findFirst({ where: { recipient }, orderBy: { createdAt: 'desc' } });
  if (!row) throw new Error(`no message for ${recipient}`);
  return row.body;
}

export async function lastCode(t: TestApp, recipient: string): Promise<string> {
  const m = (await lastMessage(t, recipient)).match(/\b(\d{6})\b/);
  if (!m) throw new Error('no code in message');
  return m[1];
}

export interface Signed {
  id: string;
  email: string;
  token: string;
  auth: { Authorization: string };
  cookie: string;
}

let counter = 0;
export const uniqueEmail = (prefix = 'user'): string => `${prefix}${++counter}-${Date.now()}@example.test`;

const pickCookie = (res: request.Response): string => {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith('sw_rt='))?.split(';')[0] ?? '';
};

/** Registers and verifies a customer through the public API. */
export async function signUpCustomer(t: TestApp, email = uniqueEmail(), fullName = 'Test Customer'): Promise<Signed> {
  await t.http.post('/api/v1/auth/register').send({ fullName, email, password: PASSWORD }).expect(202);
  const res = await t.http.post('/api/v1/auth/verify-email').send({ email, code: await lastCode(t, email), password: PASSWORD }).expect(200);
  const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
  return { id: user.id, email, token: res.body.accessToken, auth: { Authorization: `Bearer ${res.body.accessToken}` }, cookie: pickCookie(res) };
}

/** Creates a staff account directly (staff are never self-registered) and signs in with password + TOTP. */
export async function signInStaff(t: TestApp, role: Role, email = uniqueEmail(role.toLowerCase())): Promise<Signed & { secret: string }> {
  const secret = generateTotpSecret();
  const user = await t.prisma.user.create({
    data: {
      email,
      fullName: `${role} User`,
      role,
      passwordHash: await hashPassword(PASSWORD),
      emailVerifiedAt: new Date(),
      mfaSecretEnc: encrypt(process.env.DATA_ENCRYPTION_KEY!, secret),
      mfaEnabledAt: new Date(),
    },
  });
  const res = await t.http.post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
  const auth = { Authorization: `Bearer ${res.body.accessToken}` };
  await t.http.post('/api/v1/auth/mfa/verify').set(auth).send({ code: totp(secret) }).expect(204);
  return { id: user.id, email, token: res.body.accessToken, auth, cookie: pickCookie(res), secret };
}

export { pickCookie };
