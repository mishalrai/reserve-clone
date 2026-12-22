import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { UserDocumentType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { BookingsService } from '../bookings/bookings.service';
import { randomToken } from '../common/crypto';
import { AuthUser } from '../common/decorators';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class UsersService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly bookings: BookingsService,
    private readonly notifications: NotificationsService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs.registerRecurring('codes.purge', 3_600_000, () => this.purgeOldCodes());
  }

  async updateProfile(user: AuthUser, patch: { fullName?: string; marketingOptIn?: boolean }) {
    await this.prisma.user.update({ where: { id: user.id }, data: patch });
    return this.auth.me(user);
  }

  /** Sends a code to the number. The number is attached to the account only once the code is confirmed. */
  async requestPhone(user: AuthUser, phone: string): Promise<void> {
    const taken = await this.prisma.user.findFirst({ where: { phone, id: { not: user.id } } });
    // Say nothing about whether the number belongs to someone else; simply send no code.
    if (taken) return;
    await this.auth.sendCode('PHONE_VERIFY', phone, user.id);
  }

  async confirmPhone(user: AuthUser, phone: string, code: string, proof: { password?: string; stepUpCode?: string }, ip?: string) {
    const invalid = () => new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    // A phone number is a way to sign in, so attaching one needs more than a live session.
    await this.auth.assertStepUp(user, { password: proof.password, code: proof.stepUpCode }, { ip });
    const pending = await this.prisma.oneTimeCode.findFirst({
      where: { purpose: 'PHONE_VERIFY', identifier: phone, userId: user.id, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    // The newest code for this number must have been issued to this account.
    if (!pending) throw invalid();
    const issuedTo = await this.auth.consumeCode('PHONE_VERIFY', phone, code);
    if (issuedTo !== user.id) throw invalid();
    const { email } = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
    let previous: string | null;
    try {
      ({ previous } = await this.auth.replacePhone(user, phone));
    } catch {
      throw new ConflictException('This number cannot be used');
    }
    const before = { phone: previous, email };
    await this.audit.log({ actor: user, action: 'user.phone_changed', targetType: 'User', targetId: user.id, ip, meta: { hadPhone: !!before.phone } });
    const notice = 'A phone number was added to your Sawari account and can now be used to sign in. If this was not you, reset your password and contact support.';
    await this.notifications.send('EMAIL', before.email, notice, { subject: 'Phone number added to your account' });
    if (before.phone && before.phone !== phone) await this.notifications.send('SMS', before.phone, 'This number was removed from a Sawari account. If this was not you, contact support.');
    return this.auth.me(user);
  }

  async addDocument(user: AuthUser, file: Buffer, input: { type: UserDocumentType; number?: string; expiresOn?: Date }) {
    if (input.expiresOn && input.expiresOn <= new Date()) throw new BadRequestException('This document has expired');
    const stored = await this.storage.save(file, { ownerUserId: user.id, purpose: 'identity', visibility: 'PRIVATE' });
    try {
      const doc = await this.prisma.$transaction(async (tx) => {
        // Same per-account lock as account deletion, so a document can never be attached to an
        // account that is being erased, and the pending limit holds under parallel uploads.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'user:' + user.id}))::text`;
        const account = await tx.user.findUnique({ where: { id: user.id }, select: { status: true } });
        if (account?.status !== 'ACTIVE') throw new ConflictException('Account is not active');
        const open = await tx.userDocument.count({ where: { userId: user.id, status: 'PENDING' } });
        if (open >= 5) throw new ConflictException('You already have documents waiting for review');
        return tx.userDocument.create({ data: { userId: user.id, type: input.type, fileId: stored.id, number: input.number, expiresOn: input.expiresOn } });
      });
      return this.documentView(doc);
    } catch (e) {
      await this.storage.remove(stored.id);
      throw e;
    }
  }

  private documentView(d: { id: string; type: UserDocumentType; status: string; number: string | null; expiresOn: Date | null; reviewNote: string | null; createdAt: Date; fileId: string }) {
    return { id: d.id, type: d.type, status: d.status, number: d.number, expiresOn: d.expiresOn, reviewNote: d.reviewNote, createdAt: d.createdAt, file: `/api/v1/files/${d.fileId}` };
  }

  async documents(user: AuthUser) {
    const rows = await this.prisma.userDocument.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } });
    return rows.map((d) => this.documentView(d));
  }

  /** A document can be withdrawn while it is still waiting for review. */
  async removeDocument(user: AuthUser, id: string): Promise<void> {
    const doc = await this.prisma.userDocument.findFirst({ where: { id, userId: user.id } });
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.status === 'APPROVED') throw new ConflictException('An approved document cannot be removed');
    await this.prisma.userDocument.delete({ where: { id } });
    await this.storage.remove(doc.fileId);
  }

  /**
   * Closes the account. Personal details and documents are erased; bookings and payments stay,
   * as financial records, attached to an anonymous placeholder.
   * Requires fresh confirmation, and runs entirely under the per-account lock and the account's
   * booking row locks, so nothing can be opened on the account while it is being closed.
   */
  async deleteAccount(user: AuthUser, proof: { password?: string; code?: string }, ip?: string): Promise<void> {
    await this.auth.assertStepUp(user, proof, { ip });
    const original = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'user:' + user.id}))::text`;
      const held = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "userId" = ${user.id} FOR UPDATE`;
      void held;
      const bookings = await tx.booking.findMany({ where: { userId: user.id, status: { in: ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'] } } });
      const open = bookings.filter((b) => b.status !== 'HELD');
      if (open.length) throw new ConflictException({ statusCode: 409, code: 'OPEN_BOOKINGS', message: 'Cancel or complete your open bookings first' });
      const pendingRefunds = await tx.refund.count({ where: { booking: { userId: user.id }, status: { in: ['REQUESTED', 'APPROVED'] } } });
      if (pendingRefunds) throw new ConflictException({ statusCode: 409, code: 'OPEN_REFUNDS', message: 'You have a refund in progress' });
      // Abandon anything still sitting in checkout so the vehicles go back on sale.
      for (const b of bookings) await this.bookings.close(tx, b, 'CANCELLED', { actorId: user.id, reason: 'Account closed' });

      await tx.userDocument.deleteMany({ where: { userId: user.id } });
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.notification.deleteMany({ where: { userId: user.id } });
      // The rows behind the code-guess limiter are kept (detached and spent) until they age out;
      // deleting them would hand anyone a way to reset the limit. A scheduled purge removes them.
      await tx.oneTimeCode.updateMany({ where: { userId: user.id }, data: { userId: null, consumedAt: new Date() } });
      await tx.booking.updateMany({
        where: { userId: user.id },
        data: { contactName: null, contactPhone: null, contactEmail: null, pickupPoint: null, dropoffPoint: null, flightNumber: null, notes: null },
      });
      await tx.user.update({
        where: { id: user.id },
        data: {
          status: 'DELETED',
          email: `deleted-${randomToken(12)}@deleted.invalid`,
          fullName: 'Deleted user',
          phone: null,
          phoneVerifiedAt: null,
          passwordHash: null,
          googleSub: null,
          mfaSecretEnc: null,
          mfaEnabledAt: null,
          mfaRecoveryCodes: [],
          marketingOptIn: false,
        },
      });
      await this.audit.log({ actor: user, action: 'user.deleted_self', targetType: 'User', targetId: user.id, ip }, tx);
      await this.notifications.send('EMAIL', original.email, 'Your Sawari account has been closed and your personal details erased. If this was not you, contact support straight away.', {
        subject: 'Your account has been closed',
        tx,
      });
    });
    // Files are found by owner at this point, not from an earlier snapshot.
    const files = await this.prisma.storedFile.findMany({ where: { ownerUserId: user.id, purpose: 'identity' }, select: { id: true } });
    for (const f of files) await this.storage.remove(f.id);
  }

  /** One-time codes are useless after a day or two; this also clears limiter rows left by closed accounts. */
  async purgeOldCodes(): Promise<number> {
    // Never a code that is still valid: a staff invitation lives longer than the two days kept here.
    const res = await this.prisma.oneTimeCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 86_400_000) }, expiresAt: { lt: new Date() } } });
    return res.count;
  }
}
