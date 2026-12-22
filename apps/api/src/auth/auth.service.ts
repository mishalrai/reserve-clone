import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CodePurpose, User } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { decrypt, encrypt, hmac, randomDigits, randomToken, safeEqual, sha256 } from '../common/crypto';
import { AuthUser } from '../common/decorators';
import { addMinutes, DAY } from '../common/time';
import { ENV, Env } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { isStaff, ROLE_PERMISSIONS } from '../rbac/permissions';
import { PHONE_RE } from './dto';
import { GoogleVerifier } from './google.verifier';
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from './password';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp';

const CODE_TTL_MIN = 10;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_SECONDS = 60;
const RESET_TTL_MIN = 30;
const LOCK_AFTER_FAILURES = 5;
const REFRESH_REUSE_GRACE_MS = 10_000;

export interface SessionTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  mfaRequired: boolean;
  mfaEnrolled: boolean;
}

interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

const GENERIC_LOGIN_ERROR = 'Invalid email or password';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly google: GoogleVerifier,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ───────────── registration and email verification ─────────────

  /** Always answers the same way, so the endpoint cannot be used to discover registered emails. */
  async register(input: { fullName: string; email: string; password: string; marketingOptIn?: boolean }): Promise<void> {
    const problem = passwordProblem(input.password, [input.email.split('@')[0], ...input.fullName.split(/\s+/)]);
    if (problem) throw new BadRequestException(problem);

    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      await burnPasswordCheck(input.password);
      if (!existing.emailVerifiedAt) await this.sendCode('EMAIL_VERIFY', existing.email, existing.id);
      else {
        await this.notifications.send(
          'EMAIL',
          existing.email,
          'Someone tried to register with this email address. You already have an account; sign in or reset your password.',
          { subject: 'You already have an account' },
        );
      }
      return;
    }
    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        fullName: input.fullName,
        passwordHash: await hashPassword(input.password),
        marketingOptIn: !!input.marketingOptIn,
      },
    });
    await this.sendCode('EMAIL_VERIFY', user.email, user.id);
  }

  async verifyEmail(email: string, code: string, client: ClientInfo): Promise<SessionTokens> {
    const userId = await this.consumeCode('EMAIL_VERIFY', email, code);
    const user = await this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    return this.startSession(user, client, 'email-verify');
  }

  async resendVerification(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerifiedAt && user.status === 'ACTIVE') await this.sendCode('EMAIL_VERIFY', email, user.id);
  }

  // ───────────── password sign-in ─────────────

  async login(email: string, password: string, client: ClientInfo): Promise<SessionTokens> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash || user.status !== 'ACTIVE') {
      await burnPasswordCheck(password);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await burnPasswordCheck(password);
      throw new HttpException({ statusCode: 429, code: 'LOCKED', message: 'Too many attempts. Try again later.' }, 429);
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      await this.recordFailure(user, client);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (!user.emailVerifiedAt) {
      await this.sendCode('EMAIL_VERIFY', user.email, user.id);
      throw new ForbiddenException({ statusCode: 403, code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email to continue' });
    }
    return this.startSession(user, client, 'password');
  }

  private async recordFailure(user: User, client: ClientInfo): Promise<void> {
    const count = user.failedLoginCount + 1;
    // 5 failures lock for 1 minute, doubling with each further failure up to 1 hour.
    const lockMinutes = count >= LOCK_AFTER_FAILURES ? Math.min(60, 2 ** (count - LOCK_AFTER_FAILURES)) : 0;
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: count, lockedUntil: lockMinutes ? addMinutes(new Date(), lockMinutes) : null },
    });
    if (lockMinutes) {
      await this.audit.log({ action: 'auth.locked', targetType: 'User', targetId: user.id, ip: client.ip, meta: { failures: count } });
    }
  }

  // ───────────── one-time code sign-in ─────────────

  async requestLoginCode(identifier: string): Promise<void> {
    const user = await this.findByIdentifier(identifier);
    if (user && user.status === 'ACTIVE') await this.sendCode('LOGIN', identifier, user.id);
  }

  async loginWithCode(identifier: string, code: string, client: ClientInfo): Promise<SessionTokens> {
    const userId = await this.consumeCode('LOGIN', identifier, code);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.status !== 'ACTIVE') throw new UnauthorizedException();
    // Receiving the code at the email address proves ownership of it.
    if (!PHONE_RE.test(identifier) && !user.emailVerifiedAt) {
      await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    }
    return this.startSession(user, client, 'otp');
  }

  private findByIdentifier(identifier: string): Promise<User | null> {
    if (PHONE_RE.test(identifier)) {
      // Only a verified phone can receive sign-in codes.
      return this.prisma.user.findFirst({ where: { phone: identifier, phoneVerifiedAt: { not: null } } });
    }
    return this.prisma.user.findUnique({ where: { email: identifier } });
  }

  // ───────────── Google ─────────────

  async loginWithGoogle(idToken: string, client: ClientInfo): Promise<SessionTokens> {
    let identity;
    try {
      identity = await this.google.verify(idToken);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw new UnauthorizedException('Google sign-in failed');
    }
    if (!identity.emailVerified) throw new UnauthorizedException('Google account email is not verified');
    const email = identity.email.toLowerCase();

    let user = await this.prisma.user.findUnique({ where: { googleSub: identity.sub } });
    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        // If the local account never proved ownership of this address, whoever created it may not
        // be its owner: drop their password and sessions before handing the account to Google's user.
        const takeover = !byEmail.emailVerifiedAt;
        user = await this.prisma.user.update({
          where: { id: byEmail.id },
          data: {
            googleSub: identity.sub,
            emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date(),
            ...(takeover ? { passwordHash: null } : {}),
          },
        });
        if (takeover) await this.revokeAllSessions(user.id);
      } else {
        user = await this.prisma.user.create({
          data: { email, fullName: identity.name.slice(0, 80), googleSub: identity.sub, emailVerifiedAt: new Date() },
        });
      }
    }
    if (user.status !== 'ACTIVE') throw new UnauthorizedException();
    return this.startSession(user, client, 'google');
  }

  // ───────────── sessions ─────────────

  private async startSession(user: User, client: ClientInfo, method: string): Promise<SessionTokens> {
    const staff = isStaff(user.role);
    const refreshToken = randomToken(32);
    const expiresAt = new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * DAY);
    const session = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
      const s = await tx.session.create({
        data: {
          userId: user.id,
          ip: client.ip,
          userAgent: client.userAgent?.slice(0, 300),
          expiresAt,
          // Customers have no second factor; staff sessions start unverified.
          mfaVerified: !staff,
          refreshTokens: { create: { tokenHash: sha256(refreshToken), expiresAt } },
        },
      });
      if (staff) {
        await this.audit.log({ actor: user, action: 'auth.login', targetType: 'Session', targetId: s.id, ip: client.ip, meta: { method } }, tx);
      }
      return s;
    });
    return {
      accessToken: await this.signAccess(user.id, session.id),
      expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS,
      refreshToken,
      mfaRequired: staff,
      mfaEnrolled: !!user.mfaEnabledAt,
    };
  }

  private signAccess(userId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync({ sub: userId, sid: sessionId });
  }

  /** Rotates the refresh token. Presenting an already-rotated token ends the whole session. */
  async refresh(rawToken: string | undefined): Promise<Omit<SessionTokens, 'mfaRequired' | 'mfaEnrolled'>> {
    if (!rawToken) throw new UnauthorizedException();
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      include: { session: { include: { user: true } } },
    });
    if (!token) throw new UnauthorizedException();
    const { session } = token;
    const now = new Date();
    if (session.revokedAt || session.expiresAt <= now || token.expiresAt <= now || session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException();
    }
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: token.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) {
      const usedAt = token.usedAt ?? (await this.prisma.refreshToken.findUnique({ where: { id: token.id } }))?.usedAt;
      // Two tabs refreshing at the same moment is normal; an old token replayed later is theft.
      if (usedAt && now.getTime() - usedAt.getTime() < REFRESH_REUSE_GRACE_MS) {
        throw new ConflictException({ statusCode: 409, code: 'REFRESH_RACE', message: 'Token already rotated; retry' });
      }
      await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: now } });
      await this.audit.log({ action: 'auth.refresh_reuse', targetType: 'Session', targetId: session.id, meta: { userId: session.userId } });
      throw new UnauthorizedException();
    }
    const refreshToken = randomToken(32);
    await this.prisma.$transaction([
      this.prisma.refreshToken.create({
        data: { sessionId: session.id, tokenHash: sha256(refreshToken), expiresAt: session.expiresAt },
      }),
      this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } }),
    ]);
    return {
      accessToken: await this.signAccess(session.userId, session.id),
      expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS,
      refreshToken,
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  /** Ends the session a refresh cookie belongs to; used when the access token has already expired. */
  async logoutByRefreshToken(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
    if (token) await this.logout(token.sessionId);
  }

  listSessions(userId: string) {
    return this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true },
      orderBy: { lastSeenAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    // The user id is part of the condition, so one user can never revoke another's session.
    const res = await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) throw new BadRequestException('Session not found');
  }

  private async revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date() },
    });
  }

  // ───────────── passwords ─────────────

  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status !== 'ACTIVE') return;
    const recent = await this.prisma.oneTimeCode.findFirst({
      where: { purpose: 'PASSWORD_RESET', identifier: email, createdAt: { gt: new Date(Date.now() - CODE_RESEND_SECONDS * 1000) } },
    });
    if (recent) return;
    const token = randomToken(32);
    await this.prisma.$transaction(async (tx) => {
      await tx.oneTimeCode.updateMany({
        where: { purpose: 'PASSWORD_RESET', identifier: email, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.oneTimeCode.create({
        data: {
          purpose: 'PASSWORD_RESET',
          identifier: email,
          userId: user.id,
          secretHash: sha256(token),
          expiresAt: addMinutes(new Date(), RESET_TTL_MIN),
        },
      });
      await this.notifications.send(
        'EMAIL',
        email,
        `Use this link to choose a new password. It works once and expires in ${RESET_TTL_MIN} minutes.\n\n${this.env.WEB_ORIGIN}/reset-password?token=${token}\n\nIf you did not ask for this, ignore this email.`,
        { subject: 'Reset your password', sensitive: true, tx },
      );
    });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const row = await this.prisma.oneTimeCode.findFirst({
      where: { purpose: 'PASSWORD_RESET', secretHash: sha256(token), consumedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!row?.userId) throw new BadRequestException('This reset link is invalid or has expired');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: row.userId } });
    const problem = passwordProblem(password, [user.email.split('@')[0], ...user.fullName.split(/\s+/)]);
    if (problem) throw new BadRequestException(problem);
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.oneTimeCode.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (claimed.count === 0) throw new BadRequestException('This reset link is invalid or has expired');
      await tx.user.update({
        where: { id: user.id },
        // Following the emailed link proves ownership of the address.
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
      });
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ actor: user, action: 'auth.password_reset', targetType: 'User', targetId: user.id }, tx);
    });
  }

  async changePassword(auth: AuthUser, currentPassword: string | undefined, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (user.passwordHash) {
      if (!currentPassword || !(await verifyPassword(user.passwordHash, currentPassword))) {
        throw new BadRequestException('Current password is incorrect');
      }
    }
    const problem = passwordProblem(newPassword, [user.email.split('@')[0], ...user.fullName.split(/\s+/)]);
    if (problem) throw new BadRequestException(problem);
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } });
    await this.revokeAllSessions(user.id, auth.sessionId);
    await this.audit.log({ actor: auth, action: 'auth.password_changed', targetType: 'User', targetId: user.id });
  }

  // ───────────── second factor (staff) ─────────────

  async mfaSetup(auth: AuthUser): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (user.mfaEnabledAt) throw new ConflictException('Second factor is already enabled');
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaSecretEnc: encrypt(this.env.DATA_ENCRYPTION_KEY, secret) },
    });
    return { secret, otpauthUri: otpauthUri(secret, user.email, 'Sawari') };
  }

  async mfaEnable(auth: AuthUser, code: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (user.mfaEnabledAt) throw new ConflictException('Second factor is already enabled');
    if (!user.mfaSecretEnc) throw new BadRequestException('Start setup first');
    if (!verifyTotp(decrypt(this.env.DATA_ENCRYPTION_KEY, user.mfaSecretEnc), code)) {
      throw new BadRequestException('Incorrect code');
    }
    const recoveryCodes = Array.from({ length: 8 }, () => randomToken(9));
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { mfaEnabledAt: new Date(), mfaRecoveryCodes: recoveryCodes.map((c) => sha256(c)) },
      }),
      this.prisma.session.update({ where: { id: auth.sessionId }, data: { mfaVerified: true } }),
    ]);
    await this.audit.log({ actor: auth, action: 'auth.mfa_enabled', targetType: 'User', targetId: user.id });
    return { recoveryCodes };
  }

  async mfaVerify(auth: AuthUser, code: string, client: ClientInfo): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (!user.mfaEnabledAt || !user.mfaSecretEnc) throw new BadRequestException('Second factor is not set up');
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException({ statusCode: 429, code: 'LOCKED', message: 'Too many attempts. Try again later.' }, 429);
    }
    let ok = verifyTotp(decrypt(this.env.DATA_ENCRYPTION_KEY, user.mfaSecretEnc), code);
    let usedRecovery = false;
    if (!ok) {
      const hashed = sha256(code);
      if (user.mfaRecoveryCodes.includes(hashed)) {
        // Recovery codes are single-use; remove it only if it is still there.
        const res = await this.prisma.user.updateMany({
          where: { id: user.id, mfaRecoveryCodes: { has: hashed } },
          data: { mfaRecoveryCodes: user.mfaRecoveryCodes.filter((c) => c !== hashed) },
        });
        ok = usedRecovery = res.count === 1;
      }
    }
    if (!ok) {
      await this.recordFailure(user, client);
      throw new UnauthorizedException('Incorrect code');
    }
    await this.prisma.$transaction([
      this.prisma.session.update({ where: { id: auth.sessionId }, data: { mfaVerified: true } }),
      this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } }),
    ]);
    if (usedRecovery) await this.audit.log({ actor: auth, action: 'auth.mfa_recovery_used', targetType: 'User', targetId: user.id, ip: client.ip });
  }

  // ───────────── profile ─────────────

  async me(auth: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    return {
      id: u.id,
      email: u.email,
      emailVerified: !!u.emailVerifiedAt,
      phone: u.phone,
      phoneVerified: !!u.phoneVerifiedAt,
      fullName: u.fullName,
      role: u.role,
      hasPassword: !!u.passwordHash,
      marketingOptIn: u.marketingOptIn,
      mfaEnrolled: !!u.mfaEnabledAt,
      mfaVerified: auth.mfaVerified,
      permissions: ROLE_PERMISSIONS[u.role],
    };
  }

  // ───────────── one-time codes ─────────────

  /** Sends a six-digit code unless one was sent in the last minute. Used for email, phone and sign-in codes. */
  async sendCode(purpose: CodePurpose, identifier: string, userId: string): Promise<void> {
    const recent = await this.prisma.oneTimeCode.findFirst({
      where: { purpose, identifier, createdAt: { gt: new Date(Date.now() - CODE_RESEND_SECONDS * 1000) } },
    });
    if (recent) return;
    const code = randomDigits(6);
    const text = `Your Sawari code is ${code}. It expires in ${CODE_TTL_MIN} minutes. Do not share it with anyone.`;
    await this.prisma.$transaction(async (tx) => {
      await tx.oneTimeCode.updateMany({ where: { purpose, identifier, consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.oneTimeCode.create({
        data: {
          purpose,
          identifier,
          userId,
          secretHash: hmac(this.env.DATA_ENCRYPTION_KEY, `${purpose}:${identifier}:${code}`),
          expiresAt: addMinutes(new Date(), CODE_TTL_MIN),
        },
      });
      if (PHONE_RE.test(identifier)) await this.notifications.send('SMS', identifier, text, { sensitive: true, tx });
      else await this.notifications.send('EMAIL', identifier, text, { subject: 'Your verification code', sensitive: true, tx });
    });
  }

  /** Checks a code and burns it. Wrong guesses count against the code; five and it is dead. */
  async consumeCode(purpose: CodePurpose, identifier: string, code: string): Promise<string> {
    const invalid = () => new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    const row = await this.prisma.oneTimeCode.findFirst({
      where: { purpose, identifier, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || !row.userId || row.attempts >= CODE_MAX_ATTEMPTS) throw invalid();
    const expected = hmac(this.env.DATA_ENCRYPTION_KEY, `${purpose}:${identifier}:${code}`);
    if (!safeEqual(expected, row.secretHash)) {
      await this.prisma.oneTimeCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw invalid();
    }
    const claimed = await this.prisma.oneTimeCode.updateMany({
      where: { id: row.id, consumedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) throw invalid();
    return row.userId;
  }
}
