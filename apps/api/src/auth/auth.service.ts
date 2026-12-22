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
import { addMinutes, DAY, HOUR } from '../common/time';
import { ENV, Env } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { isStaff, ROLE_PERMISSIONS } from '../rbac/permissions';
import { PHONE_RE } from './dto';
import { GoogleVerifier } from './google.verifier';
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from './password';
import { generateTotpSecret, matchTotpStep, otpauthUri } from './totp';

const CODE_TTL_MIN = 10;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_SECONDS = 60;
const RESET_TTL_MIN = 30;
/** A new member of staff may not open their email for a weekend; the invitation waits three days. */
export const INVITE_TTL_HOURS = 72;
const LOCK_AFTER_FAILURES = 5;
const REFRESH_REUSE_GRACE_MS = 10_000;
/** Wrong guesses allowed per identifier and purpose in a day, however many codes are issued. */
const CODE_DAILY_FAILURE_LIMIT = 15;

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
      if (!existing.emailVerifiedAt) {
        // Nobody has proved ownership yet, so the newest registrant's details replace the old ones.
        // Verification then requires this password (see verifyEmail), so an earlier registrant
        // cannot keep a password on an account someone else goes on to verify.
        const passwordHash = await hashPassword(input.password);
        // Conditional on still being unverified: if the owner verified in the meantime, nothing is touched.
        const replaced = await this.prisma.user.updateMany({
          where: { id: existing.id, emailVerifiedAt: null },
          data: { passwordHash, fullName: input.fullName, marketingOptIn: !!input.marketingOptIn },
        });
        if (replaced.count === 1) {
          await this.revokeAllSessions(existing.id);
          await this.sendCode('EMAIL_VERIFY', existing.email, existing.id);
        }
      } else {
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

  /**
   * The code proves control of the mailbox; the password proves this is the person who registered.
   * Requiring both means a password planted by someone else can never end up on a verified account.
   * The code is checked first, so the password can only be tried by someone holding a valid code,
   * and wrong passwords are not charged against the code.
   */
  async verifyEmail(email: string, code: string, password: string, client: ClientInfo): Promise<SessionTokens> {
    const invalid = () => new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    const pending = await this.prisma.user.findUnique({ where: { email } });
    if (!pending?.passwordHash || pending.emailVerifiedAt || pending.status !== 'ACTIVE') {
      await burnPasswordCheck(password);
      throw invalid();
    }
    // Hash first so every path costs the same; the result is only used once the code has checked out.
    const passwordOk = await verifyPassword(pending.passwordHash, password);
    const codeRow = await this.checkCode('EMAIL_VERIFY', email, code);
    if (!passwordOk) throw invalid();
    await this.burnCode(codeRow.id);
    // Only if the account is still unverified and still has the password that was just checked;
    // a concurrent re-registration changes the hash and makes this a no-op.
    const done = await this.prisma.user.updateMany({
      where: { id: pending.id, emailVerifiedAt: null, passwordHash: pending.passwordHash },
      data: { emailVerifiedAt: new Date() },
    });
    if (done.count !== 1) throw invalid();
    return this.startSession({ ...pending, emailVerifiedAt: new Date() }, client, 'email-verify');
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
    const attempt = await this.reserveAttempt(user.id, 'password');
    if (attempt === null) {
      // Locked. Same answer as a wrong password: a distinct reply would reveal that the account exists.
      await burnPasswordCheck(password);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      await this.afterFailure(user, attempt, 'password', client);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (!user.emailVerifiedAt) {
      await this.sendCode('EMAIL_VERIFY', user.email, user.id);
      throw new ForbiddenException({ statusCode: 403, code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email to continue' });
    }
    return this.startSession(user, client, 'password');
  }

  /**
   * Counts an attempt before the secret is checked, in one statement, so any number of parallel
   * guesses are each counted and the lock takes effect for the very next one. The attempt that
   * reaches the threshold sets the lock itself; a correct secret then clears both.
   * Returns the attempt number, or null when the account is locked.
   * Lock length: 1 minute at 5 consecutive failures, doubling per further failure, up to 1 hour.
   */
  private async reserveAttempt(userId: string, kind: 'password' | 'mfa'): Promise<number | null> {
    const rows =
      kind === 'password'
        ? await this.prisma.$queryRaw<{ n: number }[]>`
            UPDATE "User" SET
              "failedLoginCount" = "failedLoginCount" + 1,
              "lockedUntil" = CASE WHEN "failedLoginCount" + 1 >= ${LOCK_AFTER_FAILURES}
                THEN timezone('UTC', now()) + make_interval(mins => LEAST(60, power(2, LEAST(6, "failedLoginCount" + 1 - ${LOCK_AFTER_FAILURES}))::int))
                ELSE "lockedUntil" END
            WHERE "id" = ${userId} AND ("lockedUntil" IS NULL OR "lockedUntil" <= timezone('UTC', now()))
            RETURNING "failedLoginCount" AS n`
        : await this.prisma.$queryRaw<{ n: number }[]>`
            UPDATE "User" SET
              "mfaFailedCount" = "mfaFailedCount" + 1,
              "mfaLockedUntil" = CASE WHEN "mfaFailedCount" + 1 >= ${LOCK_AFTER_FAILURES}
                THEN timezone('UTC', now()) + make_interval(mins => LEAST(60, power(2, LEAST(6, "mfaFailedCount" + 1 - ${LOCK_AFTER_FAILURES}))::int))
                ELSE "mfaLockedUntil" END
            WHERE "id" = ${userId} AND ("mfaLockedUntil" IS NULL OR "mfaLockedUntil" <= timezone('UTC', now()))
            RETURNING "mfaFailedCount" AS n`;
    return rows.length ? Number(rows[0].n) : null;
  }

  private async afterFailure(user: User, attempt: number, kind: 'password' | 'mfa', client: ClientInfo): Promise<void> {
    if (attempt < LOCK_AFTER_FAILURES) return;
    await this.audit.log({ action: kind === 'password' ? 'auth.locked' : 'auth.mfa_locked', targetType: 'User', targetId: user.id, ip: client.ip, meta: { failures: attempt } });
    if (attempt === LOCK_AFTER_FAILURES) {
      await this.notifications.send(
        'EMAIL',
        user.email,
        kind === 'password'
          ? 'Sign-in to your account was paused for a short time after several wrong passwords. If this was not you, reset your password.'
          : 'Sign-in to your account was paused for a short time after several wrong authenticator codes. If this was not you, change your password now.',
        { subject: 'Sign-in temporarily paused' },
      );
    }
  }

  // ───────────── one-time code sign-in ─────────────

  async requestLoginCode(identifier: string): Promise<void> {
    const user = await this.findByIdentifier(identifier);
    if (user && user.status === 'ACTIVE') await this.sendCode('LOGIN', identifier, user.id);
  }

  async loginWithCode(identifier: string, code: string, client: ClientInfo): Promise<SessionTokens> {
    const userId = await this.consumeCode('LOGIN', identifier, code);
    // The address or number must still belong to the account the code was issued for: a code
    // sent to a phone that has since been replaced or moved must not open anything.
    const user = await this.findByIdentifier(identifier);
    if (!user || user.id !== userId || user.status !== 'ACTIVE') {
      throw new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    }
    // Receiving the code at the email address proves ownership of it. Whoever set a password on
    // this account before that proof may not be the owner, so the password and sessions go.
    if (!PHONE_RE.test(identifier) && !user.emailVerifiedAt) {
      const verified = await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date(), passwordHash: null },
      });
      await this.revokeAllSessions(user.id);
      return this.startSession(verified, client, 'otp');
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
      // The account is in use: an invitation still lying in a mailbox is no longer needed and must not work.
      await tx.oneTimeCode.updateMany({ where: { purpose: 'STAFF_INVITE', userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
      const s = await tx.session.create({
        data: {
          userId: user.id,
          ip: client.ip,
          userAgent: client.userAgent?.slice(0, 300),
          expiresAt,
          // Every session starts without a verified second factor. The guard demands it only from
          // staff, so a customer later promoted to staff cannot ride in on an old session.
          mfaVerified: false,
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
      // The token travels in the URL fragment, which browsers never send to servers, so it cannot
      // end up in proxy or access logs or in a Referer header.
      await this.notifications.send(
        'EMAIL',
        email,
        `Use this link to choose a new password. It works once and expires in ${RESET_TTL_MIN} minutes.\n\n${this.env.WEB_ORIGIN}/reset-password#token=${token}\n\nIf you did not ask for this, ignore this email.`,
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
      // A password chosen this way makes any staff invitation still in the inbox pointless; it must not stay usable.
      await tx.oneTimeCode.updateMany({ where: { purpose: 'STAFF_INVITE', userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
      await this.audit.log({ actor: user, action: 'auth.password_reset', targetType: 'User', targetId: user.id }, tx);
    });
  }

  // ───────────── staff invitations ─────────────

  /**
   * Emails a new member of staff a single-use link to choose their password. Only the hash of
   * the token is stored. Any earlier invitation for the same person stops working, so there is
   * never more than one live link. Runs in the caller's transaction, with the account's creation
   * or the re-send's audit entry.
   */
  async issueStaffInvite(tx: Tx, user: { id: string; email: string }): Promise<void> {
    const now = new Date();
    await tx.oneTimeCode.updateMany({ where: { purpose: 'STAFF_INVITE', userId: user.id, consumedAt: null }, data: { consumedAt: now } });
    const token = randomToken(32);
    await tx.oneTimeCode.create({
      data: {
        purpose: 'STAFF_INVITE',
        identifier: user.email,
        userId: user.id,
        secretHash: sha256(token),
        expiresAt: new Date(now.getTime() + INVITE_TTL_HOURS * HOUR),
      },
    });
    // In the URL fragment, like the reset link, so the token never reaches a server or proxy log.
    await this.notifications.send(
      'EMAIL',
      user.email,
      `You have been given a staff account. Use this link to choose your password. It works once and expires in ${INVITE_TTL_HOURS} hours.\n\n${this.env.WEB_ORIGIN}/admin/accept-invite#token=${token}\n\nYou will set up a second sign-in step the first time you sign in. If you were not expecting this, ignore this email.`,
      { subject: 'Set up your staff account', sensitive: true, tx },
    );
  }

  /**
   * Accepts a staff invitation by choosing a password. Following the emailed link proves the
   * address, so it is marked verified. No session is started; any that somehow existed are ended.
   * The second factor is enrolled at first sign-in as for any member of staff.
   */
  async acceptStaffInvite(token: string, password: string, client: ClientInfo = {}): Promise<void> {
    const invalid = () => new BadRequestException({ statusCode: 400, code: 'INVITE_INVALID', message: 'This invitation is invalid or has expired' });
    const row = await this.prisma.oneTimeCode.findFirst({
      where: { purpose: 'STAFF_INVITE', secretHash: sha256(token), consumedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!row?.userId) throw invalid();
    const user = await this.prisma.user.findUnique({ where: { id: row.userId } });
    // An invitation is only good for the account it was sent to, while that account is active staff.
    // It is also only good until the account is first set up: once the address has been verified
    // (by accepting, or by any other route) a leftover invitation must not be able to set a password.
    if (!user || user.status !== 'ACTIVE' || !isStaff(user.role) || user.email !== row.identifier || user.emailVerifiedAt) throw invalid();
    const problem = passwordProblem(password, [user.email.split('@')[0], ...user.fullName.split(/\s+/)]);
    if (problem) throw new BadRequestException(problem);
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.oneTimeCode.updateMany({ where: { id: row.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
      if (claimed.count === 0) throw invalid();
      // Re-checked in the same statement that writes: the account may have been suspended or demoted a moment ago.
      const updated = await tx.user.updateMany({
        where: { id: user.id, status: 'ACTIVE', role: user.role, emailVerifiedAt: null },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null, emailVerifiedAt: now },
      });
      if (updated.count === 0) throw invalid();
      // Any other outstanding invitation for the account is spent, and nothing signed in before now survives.
      await tx.oneTimeCode.updateMany({ where: { purpose: 'STAFF_INVITE', userId: user.id, consumedAt: null }, data: { consumedAt: now } });
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
      await this.audit.log({ actor: user, action: 'auth.invite_accepted', targetType: 'User', targetId: user.id, ip: client.ip }, tx);
    });
  }

  /**
   * Changes the password, or sets the first one. Either way it needs fresh proof: the current
   * password, or for an account that has none, a code just emailed to it. Without that, a
   * stolen session could plant a password and use it to pass every later confirmation.
   */
  async changePassword(auth: AuthUser, proof: { currentPassword?: string; stepUpCode?: string }, newPassword: string, client: ClientInfo = {}): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    const problem = passwordProblem(newPassword, [user.email.split('@')[0], ...user.fullName.split(/\s+/)]);
    if (problem) throw new BadRequestException(problem);
    await this.assertStepUp(auth, { password: proof.currentPassword, code: proof.stepUpCode }, client);
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } });
    await this.prisma.oneTimeCode.updateMany({ where: { purpose: 'STAFF_INVITE', userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
    await this.revokeAllSessions(user.id, auth.sessionId);
    await this.audit.log({ actor: auth, action: 'auth.password_changed', targetType: 'User', targetId: user.id, ip: client.ip });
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
    const step = matchTotpStep(decrypt(this.env.DATA_ENCRYPTION_KEY, user.mfaSecretEnc), code);
    if (step === null) throw new BadRequestException('Incorrect code');
    const recoveryCodes = Array.from({ length: 8 }, () => randomToken(9));
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { mfaEnabledAt: new Date(), mfaLastUsedStep: step, mfaFailedCount: 0, mfaLockedUntil: null, mfaRecoveryCodes: recoveryCodes.map((c) => sha256(c)) },
      }),
      this.prisma.session.update({ where: { id: auth.sessionId }, data: { mfaVerified: true } }),
    ]);
    await this.audit.log({ actor: auth, action: 'auth.mfa_enabled', targetType: 'User', targetId: user.id });
    return { recoveryCodes };
  }

  async mfaVerify(auth: AuthUser, code: string, client: ClientInfo): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (!user.mfaEnabledAt || !user.mfaSecretEnc) throw new BadRequestException('Second factor is not set up');
    // Counted separately from password failures and cleared only by a correct code, so signing
    // in again with the password does not buy more guesses.
    const attempt = await this.reserveAttempt(user.id, 'mfa');
    if (attempt === null) {
      throw new HttpException({ statusCode: 429, code: 'LOCKED', message: 'Too many attempts. Try again later.' }, 429);
    }
    let ok = false;
    let usedRecovery = false;
    const step = matchTotpStep(decrypt(this.env.DATA_ENCRYPTION_KEY, user.mfaSecretEnc), code);
    if (step !== null) {
      // Each code works once: the stored step only ever moves forward, and the condition makes
      // two simultaneous uses of the same code race for a single winner.
      const res = await this.prisma.user.updateMany({
        where: { id: user.id, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
        data: { mfaLastUsedStep: step },
      });
      ok = res.count === 1;
    } else {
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
      await this.afterFailure(user, attempt, 'mfa', client);
      throw new UnauthorizedException('Incorrect code');
    }
    await this.prisma.$transaction([
      this.prisma.session.update({ where: { id: auth.sessionId }, data: { mfaVerified: true } }),
      this.prisma.user.update({ where: { id: user.id }, data: { mfaFailedCount: 0, mfaLockedUntil: null } }),
    ]);
    if (usedRecovery) await this.audit.log({ actor: auth, action: 'auth.mfa_recovery_used', targetType: 'User', targetId: user.id, ip: client.ip });
  }

  // ───────────── step-up confirmation ─────────────

  /** Emails a confirmation code to an account that has no password to confirm with. */
  async requestStepUp(auth: AuthUser): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    await this.sendCode('STEP_UP', user.email, user.id);
  }

  /**
   * Fresh proof that the person at the keyboard is the account holder, demanded before
   * irreversible or credential-changing actions. A stolen session token alone is not enough:
   * accounts with a password must give it; accounts without one must give a code just sent to
   * their email. Wrong passwords count towards the normal sign-in lock.
   */
  async assertStepUp(auth: AuthUser, proof: { password?: string; code?: string }, client: ClientInfo): Promise<void> {
    const refuse = () => new ForbiddenException({ statusCode: 403, code: 'STEP_UP_REQUIRED', message: 'Confirm it is you to continue' });
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (user.passwordHash) {
      if (!proof.password) throw refuse();
      const attempt = await this.reserveAttempt(user.id, 'password');
      if (attempt === null) {
        await burnPasswordCheck(proof.password);
        throw refuse();
      }
      if (!(await verifyPassword(user.passwordHash, proof.password))) {
        await this.afterFailure(user, attempt, 'password', client);
        throw refuse();
      }
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
      return;
    }
    if (!proof.code) throw refuse();
    let issuedTo: string;
    try {
      issuedTo = await this.consumeCode('STEP_UP', user.email, proof.code);
    } catch {
      throw refuse();
    }
    if (issuedTo !== user.id) throw refuse();
  }

  /**
   * Replaces the account's sign-in phone in one step: the new number is set, sign-in codes
   * still outstanding for the old number are cancelled, and every other session is ended.
   */
  async replacePhone(auth: AuthUser, phone: string): Promise<{ previous: string | null }> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: auth.id }, select: { phone: true } });
      await tx.user.update({ where: { id: auth.id }, data: { phone, phoneVerifiedAt: new Date() } });
      if (before.phone && before.phone !== phone) {
        await tx.oneTimeCode.updateMany({ where: { identifier: before.phone, consumedAt: null }, data: { consumedAt: new Date() } });
      }
      await tx.session.updateMany({ where: { userId: auth.id, revokedAt: null, id: { not: auth.sessionId } }, data: { revokedAt: new Date() } });
      return { previous: before.phone };
    });
  }

  /** Ends every other session of the account, keeping the one in use. */
  revokeOtherSessions(auth: AuthUser): Promise<void> {
    return this.revokeAllSessions(auth.id, auth.sessionId);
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

  /** Wrong guesses against this identifier and purpose in the last day, across every code issued. */
  private async codeFailures(purpose: CodePurpose, identifier: string): Promise<number> {
    const sum = await this.prisma.oneTimeCode.aggregate({
      where: { purpose, identifier, createdAt: { gt: new Date(Date.now() - DAY) } },
      _sum: { attempts: true },
    });
    return sum._sum.attempts ?? 0;
  }

  /**
   * Sends a six-digit code unless one was sent in the last minute. Used for email, phone and
   * sign-in codes. Asking for fresh codes does not reset the guess allowance: once the daily
   * limit of wrong guesses is reached, no further codes are issued or accepted until it ages out.
   */
  async sendCode(purpose: CodePurpose, identifier: string, userId: string): Promise<void> {
    const recent = await this.prisma.oneTimeCode.findFirst({
      where: { purpose, identifier, createdAt: { gt: new Date(Date.now() - CODE_RESEND_SECONDS * 1000) } },
    });
    if (recent) return;
    if ((await this.codeFailures(purpose, identifier)) >= CODE_DAILY_FAILURE_LIMIT) return;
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

  /**
   * Checks a code without using it up. Five wrong guesses kill a code, and the daily limit covers
   * re-issued codes. That limit can be run down by someone who merely knows the address; the
   * emailed reset link is a separate, unguessable path that always remains open to the owner.
   */
  private async checkCode(purpose: CodePurpose, identifier: string, code: string) {
    const invalid = () => new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    if ((await this.codeFailures(purpose, identifier)) >= CODE_DAILY_FAILURE_LIMIT) throw invalid();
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
    return { id: row.id, userId: row.userId };
  }

  private async burnCode(id: string): Promise<void> {
    const claimed = await this.prisma.oneTimeCode.updateMany({
      where: { id, consumedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    }
  }

  /** Checks a code and uses it up; returns the user it was issued to. */
  async consumeCode(purpose: CodePurpose, identifier: string, code: string): Promise<string> {
    const row = await this.checkCode(purpose, identifier, code);
    await this.burnCode(row.id);
    return row.userId;
  }
}
