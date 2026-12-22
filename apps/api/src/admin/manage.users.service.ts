import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role, UserStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { hashPassword } from '../auth/password';
import { randomToken } from '../common/crypto';
import { AuthUser } from '../common/decorators';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { can, isStaff, STAFF_ROLES } from '../rbac/permissions';

/**
 * The only user columns this module ever reads for a response. Password hashes, second-factor
 * secrets, recovery codes and the Google subject are not in the list, so they cannot leak.
 */
const userSelect = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  phoneVerifiedAt: true,
  mfaEnabledAt: true,
  lockedUntil: true,
  marketingOptIn: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

const view = ({ mfaEnabledAt, ...u }: UserRow) => ({ ...u, mfaEnabled: mfaEnabledAt !== null });

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });

@Injectable()
export class ManageUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async list(q: { search?: string; kind?: 'customer' | 'staff'; role?: Role; status?: UserStatus; take: number; skip: number }) {
    const where: Prisma.UserWhereInput = {
      ...(q.kind === 'customer' ? { role: 'CUSTOMER' } : q.kind === 'staff' ? { role: { in: STAFF_ROLES } } : {}),
      ...(q.role ? { AND: [{ role: q.role }] } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? { OR: [{ email: { contains: q.search, mode: 'insensitive' } }, { fullName: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }] }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, select: userSelect, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.user.count({ where }),
    ]);
    return { items: rows.map(view), total };
  }

  async detail(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: userSelect });
    if (!user) throw new NotFoundException('User not found');
    const [byStatus, documents, activeSessions] = await Promise.all([
      this.prisma.booking.groupBy({ by: ['status'], where: { userId: id }, _count: { _all: true } }),
      this.prisma.userDocument.findMany({ where: { userId: id }, select: { id: true, type: true, status: true, expiresOn: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.session.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } } }),
    ]);
    const counts = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));
    return {
      ...view(user),
      bookings: { total: byStatus.reduce((n, r) => n + r._count._all, 0), byStatus: counts },
      verification: {
        emailVerified: user.emailVerifiedAt !== null,
        phoneVerified: user.phoneVerifiedAt !== null,
        documents,
        documentsApproved: documents.filter((d) => d.status === 'APPROVED').length,
        documentsPending: documents.filter((d) => d.status === 'PENDING').length,
      },
      activeSessions,
    };
  }

  // ───────────── changes to an account ─────────────

  /**
   * Every change to who may do what runs one at a time, and re-reads the actor inside the
   * transaction: a request that passed the guard a moment before the actor was demoted or
   * suspended must not go through.
   */
  private async guarded<T>(actor: AuthUser, need: 'users.manage' | 'users.roles', fn: (tx: Tx, role: Role) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'users:access'}))::text`;
      const me = await tx.user.findUnique({ where: { id: actor.id }, select: { role: true, status: true } });
      if (!me || me.status !== 'ACTIVE' || !can(me.role, need)) throw new ForbiddenException();
      return fn(tx, me.role);
    });
  }

  private async target(tx: Tx, id: string) {
    const user = await tx.user.findUnique({ where: { id }, select: { id: true, role: true, status: true } });
    if (!user || user.status === 'DELETED') throw new NotFoundException('User not found');
    return user;
  }

  /** The system must always keep one super admin who can sign in. */
  private async assertNotLastSuperAdmin(tx: Tx, user: { id: string; role: Role; status: UserStatus }): Promise<void> {
    if (user.role !== 'SUPER_ADMIN' || user.status !== 'ACTIVE') return;
    const others = await tx.user.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', id: { not: user.id } } });
    if (others === 0) throw conflict('LAST_SUPER_ADMIN', 'The last super admin cannot be demoted or suspended');
  }

  /**
   * Ends every session of an account whose standing has just changed (suspended, role changed,
   * second factor reset) and cancels any invitation still outstanding for it, so a link sent
   * under the old standing cannot be used under the new one.
   */
  private static async revokeSessions(tx: Tx, userId: string) {
    const now = new Date();
    await tx.oneTimeCode.updateMany({ where: { purpose: 'STAFF_INVITE', userId, consumedAt: null }, data: { consumedAt: now } });
    return tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  }

  private async result(tx: Tx, id: string) {
    return view(await tx.user.findUniqueOrThrow({ where: { id }, select: userSelect }));
  }

  async suspend(actor: AuthUser, id: string, ip?: string) {
    return this.guarded(actor, 'users.manage', async (tx, myRole) => {
      const user = await this.target(tx, id);
      // Staff accounts are managed only by those who may grant roles; otherwise an admin could lock out a super admin.
      if (isStaff(user.role) && !can(myRole, 'users.roles')) throw new ForbiddenException();
      await this.assertNotLastSuperAdmin(tx, user);
      if (user.id === actor.id) throw conflict('OWN_ACCOUNT', 'You cannot suspend your own account');
      if (user.status === 'SUSPENDED') return this.result(tx, id);
      await tx.user.update({ where: { id }, data: { status: 'SUSPENDED' } });
      const { count } = await ManageUsersService.revokeSessions(tx, id);
      await this.audit.log({ actor, action: 'user.suspended', targetType: 'User', targetId: id, ip, meta: { sessionsRevoked: count } }, tx);
      return this.result(tx, id);
    });
  }

  async reactivate(actor: AuthUser, id: string, ip?: string) {
    return this.guarded(actor, 'users.manage', async (tx, myRole) => {
      const user = await this.target(tx, id);
      if (isStaff(user.role) && !can(myRole, 'users.roles')) throw new ForbiddenException();
      if (user.status === 'ACTIVE') return this.result(tx, id);
      await tx.user.update({ where: { id }, data: { status: 'ACTIVE', failedLoginCount: 0, lockedUntil: null } });
      await this.audit.log({ actor, action: 'user.reactivated', targetType: 'User', targetId: id, ip }, tx);
      return this.result(tx, id);
    });
  }

  async changeRole(actor: AuthUser, id: string, role: Role, ip?: string) {
    return this.guarded(actor, 'users.roles', async (tx) => {
      const user = await this.target(tx, id);
      if (role !== 'SUPER_ADMIN') await this.assertNotLastSuperAdmin(tx, user);
      if (user.id === actor.id) throw conflict('OWN_ROLE', 'You cannot change your own role');
      if (user.role === role) return this.result(tx, id);
      await tx.user.update({ where: { id }, data: { role } });
      // Always: the next request must be made under the new role, after signing in again.
      const { count } = await ManageUsersService.revokeSessions(tx, id);
      await this.audit.log({ actor, action: 'user.role_changed', targetType: 'User', targetId: id, ip, meta: { from: user.role, to: role, sessionsRevoked: count } }, tx);
      return this.result(tx, id);
    });
  }

  /** For a staff member who has lost their authenticator: they enrol again at next sign-in. */
  async resetMfa(actor: AuthUser, id: string, ip?: string) {
    return this.guarded(actor, 'users.roles', async (tx) => {
      const user = await this.target(tx, id);
      if (!isStaff(user.role)) throw new BadRequestException('Only staff accounts have a second factor');
      if (user.id === actor.id) throw conflict('OWN_ACCOUNT', 'You cannot reset your own second factor here');
      await tx.user.update({
        where: { id },
        data: { mfaSecretEnc: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaFailedCount: 0, mfaLockedUntil: null, mfaLastUsedStep: null },
      });
      const { count } = await ManageUsersService.revokeSessions(tx, id);
      await this.audit.log({ actor, action: 'user.mfa_reset', targetType: 'User', targetId: id, ip, meta: { sessionsRevoked: count } }, tx);
      return this.result(tx, id);
    });
  }

  /**
   * Creates a staff account nobody knows the password of and emails a single-use invitation so
   * the person chooses their own. The account, its audit entry and the invitation commit together.
   * They enrol a second factor at first sign-in.
   */
  async createStaff(actor: AuthUser, data: { email: string; fullName: string; role: Role }, ip?: string) {
    if (!isStaff(data.role)) throw new BadRequestException('role must be a staff role');
    const passwordHash = await hashPassword(randomToken(48));
    const created = await this.guarded(actor, 'users.roles', async (tx) => {
      if (await tx.user.findUnique({ where: { email: data.email }, select: { id: true } })) throw conflict('CONFLICT', 'An account with this email already exists');
      const user = await tx.user.create({ data: { email: data.email, fullName: data.fullName, role: data.role, passwordHash }, select: userSelect });
      await this.audit.log({ actor, action: 'user.staff_created', targetType: 'User', targetId: user.id, ip, meta: { role: data.role } }, tx);
      await this.auth.issueStaffInvite(tx, user);
      return user;
    });
    return view(created);
  }

  /**
   * Sends a fresh invitation to a member of staff who has not yet set up their account. The
   * previous link stops working. Someone who has already chosen a password uses "forgot password".
   */
  async resendInvite(actor: AuthUser, id: string, ip?: string) {
    return this.guarded(actor, 'users.roles', async (tx) => {
      await this.target(tx, id);
      const user = await tx.user.findUniqueOrThrow({ where: { id }, select: userSelect });
      if (!isStaff(user.role)) throw new BadRequestException('Only staff accounts are invited');
      if (user.status !== 'ACTIVE') throw conflict('NOT_ACTIVE', 'Reactivate the account before inviting again');
      if (user.emailVerifiedAt) throw conflict('ALREADY_ACCEPTED', 'This person has already set up their account');
      await this.auth.issueStaffInvite(tx, user);
      await this.audit.log({ actor, action: 'user.staff_invite_resent', targetType: 'User', targetId: id, ip }, tx);
      return view(user);
    });
  }
}
