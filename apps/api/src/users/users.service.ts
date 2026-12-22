import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { UserDocumentType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { randomToken } from '../common/crypto';
import { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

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

  async confirmPhone(user: AuthUser, phone: string, code: string) {
    const invalid = () => new BadRequestException({ statusCode: 400, code: 'INVALID_CODE', message: 'The code is incorrect or has expired' });
    const pending = await this.prisma.oneTimeCode.findFirst({
      where: { purpose: 'PHONE_VERIFY', identifier: phone, userId: user.id, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    // The newest code for this number must have been issued to this account.
    if (!pending) throw invalid();
    const issuedTo = await this.auth.consumeCode('PHONE_VERIFY', phone, code);
    if (issuedTo !== user.id) throw invalid();
    try {
      await this.prisma.user.update({ where: { id: user.id }, data: { phone, phoneVerifiedAt: new Date() } });
    } catch {
      throw new ConflictException('This number cannot be used');
    }
    return this.auth.me(user);
  }

  async addDocument(user: AuthUser, file: Buffer, input: { type: UserDocumentType; number?: string; expiresOn?: Date }) {
    if (input.expiresOn && input.expiresOn <= new Date()) throw new BadRequestException('This document has expired');
    const open = await this.prisma.userDocument.count({ where: { userId: user.id, status: 'PENDING' } });
    if (open >= 5) throw new ConflictException('You already have documents waiting for review');
    const stored = await this.storage.save(file, { ownerUserId: user.id, purpose: 'identity', visibility: 'PRIVATE' });
    const doc = await this.prisma.userDocument.create({
      data: { userId: user.id, type: input.type, fileId: stored.id, number: input.number, expiresOn: input.expiresOn },
    });
    return this.documentView(doc);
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
   */
  async deleteAccount(user: AuthUser): Promise<void> {
    const open = await this.prisma.booking.count({
      where: { userId: user.id, status: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'] } },
    });
    if (open) throw new ConflictException({ statusCode: 409, code: 'OPEN_BOOKINGS', message: 'Cancel or complete your open bookings first' });
    const pendingRefunds = await this.prisma.refund.count({ where: { booking: { userId: user.id }, status: { in: ['REQUESTED', 'APPROVED'] } } });
    if (pendingRefunds) throw new ConflictException({ statusCode: 409, code: 'OPEN_REFUNDS', message: 'You have a refund in progress' });

    const docs = await this.prisma.userDocument.findMany({ where: { userId: user.id } });
    await this.prisma.$transaction(async (tx) => {
      await tx.userDocument.deleteMany({ where: { userId: user.id } });
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.notification.deleteMany({ where: { userId: user.id } });
      await tx.oneTimeCode.deleteMany({ where: { userId: user.id } });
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
      await this.audit.log({ actor: user, action: 'user.deleted_self', targetType: 'User', targetId: user.id }, tx);
    });
    for (const d of docs) await this.storage.remove(d.fileId);
  }
}
