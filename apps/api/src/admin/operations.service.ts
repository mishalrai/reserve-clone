import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Booking, BookingStatus, Prisma, RefundStatus, ReviewStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { bookingInclude, BookingsService, FullBooking } from '../bookings/bookings.service';
import { canTransition } from '../bookings/state';
import { AuthUser } from '../common/decorators';
import { formatKtm, HOUR } from '../common/time';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });
/** Refused because the same person would be both making and checking a decision about money or identity. */
const ownWork = (message: string) => new ForbiddenException({ statusCode: 403, code: 'SEPARATION_OF_DUTIES', message });
const rupees = (paisa: number) => `Rs. ${(paisa / 100).toFixed(2)}`;

@Injectable()
export class OperationsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs.registerRecurring('bookings.confirmation-deadline', 5 * 60_000, () => this.releaseUnconfirmed());
  }

  // ───────────── bookings: reads ─────────────

  async list(q: { status?: BookingStatus; search?: string; from?: Date; to?: Date; take: number; skip: number }) {
    const where: Prisma.BookingWhereInput = {
      ...(q.status ? { status: q.status } : { status: { not: 'HELD' } }),
      ...(q.from || q.to ? { pickupAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } } : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search.toUpperCase() } },
              { contactName: { contains: q.search, mode: 'insensitive' } },
              { contactPhone: { contains: q.search } },
              { user: { email: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({ where, include: bookingInclude, orderBy: { pickupAt: 'desc' }, take: q.take, skip: q.skip }),
      this.prisma.booking.count({ where }),
    ]);
    return { items: rows.map((b) => this.view(b)), total };
  }

  async get(id: string) {
    const b = await this.prisma.booking.findUnique({ where: { id }, include: { ...bookingInclude, user: { select: { id: true, email: true, fullName: true, phone: true } } } });
    if (!b) throw new NotFoundException('Booking not found');
    return { ...this.view(b), customer: b.user };
  }

  /** Staff see what the customer sees plus what they need to run the trip. */
  private view(b: FullBooking) {
    return {
      ...this.bookings.view(b),
      userId: b.userId,
      plateNumber: b.vehicle.plateNumber,
      supplierId: b.vehicle.supplierId,
      driver: b.driver ? { id: b.driver.id, name: b.driver.fullName, phone: b.driver.phone } : null,
      payments: b.payments.map((p) => ({ id: p.id, method: p.method, status: p.status, amountPaisa: p.amountPaisa, txnId: p.txnId, createdAt: p.createdAt, verifiedAt: p.verifiedAt, reconciledAt: p.reconciledAt })),
      refunds: b.refunds.map((r) => ({ id: r.id, amountPaisa: r.amountPaisa, status: r.status, surplus: r.surplus, reason: r.reason, createdAt: r.createdAt })),
      timeline: b.events.map((e) => ({ status: e.toStatus, at: e.createdAt, actorId: e.actorId, note: e.note })),
    };
  }

  // ───────────── bookings: actions ─────────────

  /** Runs a change on one booking under its row lock and returns the fresh staff view. */
  private async withBooking(id: string, fn: (tx: Tx, booking: Booking) => Promise<void>) {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "id" = ${id} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Booking not found');
      await fn(tx, await tx.booking.findUniqueOrThrow({ where: { id } }));
    });
    return this.get(id);
  }

  private assertMove(b: Booking, to: BookingStatus): void {
    if (!canTransition(b.status, to)) throw conflict('INVALID_TRANSITION', `A ${b.status} booking cannot become ${to}`);
  }

  approve(actor: AuthUser, id: string) {
    return this.withBooking(id, async (tx, b) => {
      if (b.status !== 'PENDING_CONFIRMATION') throw conflict('INVALID_TRANSITION', 'Only bookings awaiting confirmation can be approved');
      await tx.booking.update({
        where: { id },
        data: { status: 'CONFIRMED', confirmedAt: new Date(), events: { create: { fromStatus: b.status, toStatus: 'CONFIRMED', actorId: actor.id } } },
      });
      await this.notifications.notifyUser(b.userId, { type: 'booking', title: `Booking ${b.reference} confirmed`, body: `Your booking for ${formatKtm(b.pickupAt)} is confirmed.`, data: { bookingId: id }, email: true, sms: true }, tx);
      await this.audit.log({ actor, action: 'booking.approved', targetType: 'Booking', targetId: id }, tx);
    });
  }

  /** Staff decline a booking that was waiting for confirmation. Anything paid goes back in full. */
  reject(actor: AuthUser, id: string, reason: string) {
    return this.withBooking(id, async (tx, b) => {
      if (b.status !== 'PENDING_CONFIRMATION') throw conflict('INVALID_TRANSITION', 'Only bookings awaiting confirmation can be rejected');
      await this.bookings.close(tx, b, 'REJECTED', { actorId: actor.id, reason, refundPaisa: b.paidPaisa - b.refundedPaisa, refundReason: `Rejected by staff: ${reason}` });
      await this.notifications.notifyUser(b.userId, { type: 'booking', title: `Booking ${b.reference} could not be confirmed`, body: `We are sorry, we could not confirm your booking. ${reason}`, data: { bookingId: id }, email: true }, tx);
      await this.audit.log({ actor, action: 'booking.rejected', targetType: 'Booking', targetId: id, meta: { reason } }, tx);
    });
  }

  /**
   * Staff cancel on the business's side (vehicle breakdown, road closure). Defaults to a full
   * refund of what is still refundable; a smaller amount can be given, never a larger one.
   */
  cancel(actor: AuthUser, id: string, reason: string, refundPaisa?: number) {
    return this.withBooking(id, async (tx, b) => {
      this.assertMove(b, 'CANCELLED');
      const refundable = b.paidPaisa - b.refundedPaisa;
      if (refundPaisa != null && refundPaisa > refundable) throw new BadRequestException(`At most ${rupees(refundable)} can be refunded on this booking`);
      const amount = refundPaisa ?? refundable;
      await this.bookings.close(tx, b, 'CANCELLED', { actorId: actor.id, reason, refundPaisa: amount, refundReason: `Cancelled by staff: ${reason}` });
      await this.notifications.notifyUser(
        b.userId,
        { type: 'booking', title: `Booking ${b.reference} cancelled`, body: `Your booking was cancelled by our team. ${reason}${amount > 0 ? ` A refund of ${rupees(amount)} has been requested.` : ''}`, data: { bookingId: id }, email: true, sms: true },
        tx,
      );
      await this.audit.log({ actor, action: 'booking.cancelled_by_staff', targetType: 'Booking', targetId: id, meta: { reason, refundPaisa: amount } }, tx);
    });
  }

  /** Drivers for the booking picker: active ones first, with only the fields the picker shows. */
  async assignableDrivers(q: { search?: string; take: number; skip: number }) {
    const where: Prisma.DriverWhereInput = q.search ? { OR: [{ fullName: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }] } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.driver.findMany({
        where,
        select: { id: true, fullName: true, phone: true, status: true, licenseExpiresOn: true },
        orderBy: [{ status: 'asc' }, { fullName: 'asc' }, { id: 'asc' }],
        take: q.take,
        skip: q.skip,
      }),
      this.prisma.driver.count({ where }),
    ]);
    return { items: rows.map((d) => ({ id: d.id, name: d.fullName, phone: d.phone, status: d.status, licenseExpiresOn: d.licenseExpiresOn })), total };
  }

  assignDriver(actor: AuthUser, id: string, driverId: string) {
    return this.withBooking(id, async (tx, b) => {
      if (!['PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'].includes(b.status)) throw conflict('INVALID_STATE', 'A driver cannot be assigned to this booking now');
      if (b.serviceType === 'SELF_DRIVE') throw conflict('INVALID_STATE', 'Self-drive bookings have no driver');
      // Lock the driver too, so two bookings cannot take the same driver for the same hours.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Driver" WHERE "id" = ${driverId} FOR UPDATE`;
      const driver = locked.length ? await tx.driver.findUnique({ where: { id: driverId } }) : null;
      if (!driver || driver.status !== 'ACTIVE') throw new NotFoundException('Driver not found or inactive');
      if (driver.licenseExpiresOn && driver.licenseExpiresOn <= b.endAt) throw conflict('LICENCE_EXPIRED', "The driver's licence expires before this trip ends");
      const clash = await tx.booking.findFirst({
        where: { driverId, id: { not: id }, status: { in: ['PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'] }, pickupAt: { lt: b.endAt }, endAt: { gt: b.pickupAt } },
        select: { reference: true },
      });
      if (clash) throw conflict('DRIVER_BUSY', `This driver is already on booking ${clash.reference} at that time`);
      await tx.booking.update({ where: { id }, data: { driverId } });
      if (b.status !== 'PENDING_CONFIRMATION') {
        await this.notifications.notifyUser(b.userId, { type: 'booking', title: `Driver assigned for ${b.reference}`, body: `Your driver is ${driver.fullName}, ${driver.phone}.`, data: { bookingId: id }, email: true, sms: true }, tx);
      }
      await this.audit.log({ actor, action: 'booking.driver_assigned', targetType: 'Booking', targetId: id, meta: { driverId } }, tx);
    });
  }

  start(actor: AuthUser, id: string) {
    return this.withBooking(id, async (tx, b) => {
      this.assertMove(b, 'IN_PROGRESS');
      if (b.serviceType !== 'SELF_DRIVE' && !b.driverId) throw conflict('DRIVER_REQUIRED', 'Assign a driver before starting the trip');
      if (b.pickupAt.getTime() - Date.now() > 6 * HOUR) throw conflict('TOO_EARLY', 'This trip is not due to start yet');
      await tx.booking.update({ where: { id }, data: { status: 'IN_PROGRESS', startedAt: new Date(), events: { create: { fromStatus: b.status, toStatus: 'IN_PROGRESS', actorId: actor.id } } } });
      await this.audit.log({ actor, action: 'booking.started', targetType: 'Booking', targetId: id }, tx);
    });
  }

  complete(actor: AuthUser, id: string) {
    return this.withBooking(id, async (tx, b) => {
      this.assertMove(b, 'COMPLETED');
      await tx.booking.update({ where: { id }, data: { status: 'COMPLETED', completedAt: new Date(), events: { create: { fromStatus: b.status, toStatus: 'COMPLETED', actorId: actor.id } } } });
      // The vehicle is back; it does not need to stay reserved until the planned end.
      await tx.vehicleAllocation.updateMany({ where: { bookingId: id }, data: { active: false } });
      await this.notifications.notifyUser(b.userId, { type: 'booking', title: `Trip ${b.reference} completed`, body: 'Thank you for travelling with us.', data: { bookingId: id } }, tx);
      await this.audit.log({ actor, action: 'booking.completed', targetType: 'Booking', targetId: id }, tx);
    });
  }

  noShow(actor: AuthUser, id: string) {
    return this.withBooking(id, async (tx, b) => {
      this.assertMove(b, 'NO_SHOW');
      if (b.pickupAt > new Date()) throw conflict('TOO_EARLY', 'A booking can be marked as a no-show only after its pickup time');
      await this.bookings.close(tx, b, 'NO_SHOW', { actorId: actor.id, reason: 'Customer did not show up' });
      await this.audit.log({ actor, action: 'booking.no_show', targetType: 'Booking', targetId: id }, tx);
    });
  }

  /**
   * Closes the gap flagged in review (SF-15): cash bookings that staff never confirmed are
   * released after the configured deadline, or once their pickup time has passed, instead of
   * holding a vehicle indefinitely.
   */
  async releaseUnconfirmed(): Promise<number> {
    const { confirmationDeadlineHours } = await this.settings.get();
    const now = new Date();
    const stale = await this.prisma.booking.findMany({
      // Counted from when the booking was made, not from its last change: assigning a driver or
      // recording cash must not quietly restart the clock.
      where: { status: 'PENDING_CONFIRMATION', OR: [{ createdAt: { lt: new Date(now.getTime() - confirmationDeadlineHours * HOUR) } }, { pickupAt: { lte: now } }] },
      select: { id: true },
      take: 100,
    });
    let released = 0;
    for (const { id } of stale) {
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "id" = ${id} AND "status" = 'PENDING_CONFIRMATION' FOR UPDATE SKIP LOCKED`;
        if (!locked.length) return;
        const b = await tx.booking.findUniqueOrThrow({ where: { id } });
        await this.bookings.close(tx, b, 'REJECTED', { reason: 'Not confirmed in time', refundPaisa: b.paidPaisa - b.refundedPaisa, refundReason: 'Booking was not confirmed in time' });
        await this.notifications.notifyUser(b.userId, { type: 'booking', title: `Booking ${b.reference} could not be confirmed`, body: 'We could not confirm your booking in time and have released it. Please book again or contact us.', data: { bookingId: id }, email: true }, tx);
        await this.audit.log({ action: 'booking.auto_rejected', targetType: 'Booking', targetId: id }, tx);
        released++;
      });
    }
    return released;
  }

  // ───────────── cash ─────────────

  /** Records cash handed to a driver or the office. The same key always returns the same record. */
  async recordCash(actor: AuthUser, id: string, amountPaisa: number, idempotencyKey: string) {
    const key = `cash:${id}:${idempotencyKey}`;
    return this.withBooking(id, async (tx, b) => {
      if (await tx.payment.findUnique({ where: { idempotencyKey: key } })) return;
      if (b.userId === actor.id) throw ownWork('You cannot record a payment on your own booking');
      if (!['PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(b.status)) throw conflict('INVALID_STATE', 'Cash cannot be recorded on this booking');
      const balance = b.totalPaisa - b.paidPaisa;
      if (amountPaisa > balance) throw new BadRequestException(`Only ${rupees(balance)} is outstanding on this booking`);
      const payment = await tx.payment.create({
        data: { bookingId: id, userId: b.userId, method: 'CASH', status: 'SUCCEEDED', amountPaisa, txnId: `C${randomBytes(9).toString('hex').toUpperCase()}`, idempotencyKey: key, recordedById: actor.id, verifiedAt: new Date() },
      });
      await tx.booking.update({ where: { id }, data: { paidPaisa: { increment: amountPaisa } } });
      await this.audit.log({ actor, action: 'payment.cash_recorded', targetType: 'Payment', targetId: payment.id, meta: { bookingId: id, amountPaisa } }, tx);
    });
  }

  // ───────────── payments and refunds ─────────────

  async payments(q: { status?: string; method?: string; reconciled?: boolean; from?: Date; to?: Date; take: number; skip: number }) {
    const where: Prisma.PaymentWhereInput = {
      ...(q.status ? { status: q.status as any } : {}),
      ...(q.method ? { method: q.method as any } : {}),
      ...(q.reconciled === true ? { reconciledAt: { not: null } } : q.reconciled === false ? { reconciledAt: null } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        select: { id: true, bookingId: true, method: true, status: true, amountPaisa: true, currency: true, txnId: true, providerRef: true, failureReason: true, verifiedAt: true, recordedById: true, reconciledAt: true, reconciledById: true, createdAt: true, booking: { select: { reference: true } } },
        orderBy: { createdAt: 'desc' },
        take: q.take,
        skip: q.skip,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Marks a successful payment as matched against the bank statement or cash book.
   * Cash must be checked by someone other than the person who recorded receiving it.
   */
  async reconcile(actor: AuthUser, paymentId: string) {
    const res = await this.prisma.payment.updateMany({
      where: { id: paymentId, status: 'SUCCEEDED', reconciledAt: null, userId: { not: actor.id }, OR: [{ recordedById: null }, { recordedById: { not: actor.id } }] },
      data: { reconciledAt: new Date(), reconciledById: actor.id },
    });
    if (res.count === 0) {
      const p = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { recordedById: true, userId: true, status: true, reconciledAt: true } });
      if (p?.status === 'SUCCEEDED' && !p.reconciledAt && p.recordedById === actor.id) throw ownWork('A payment you recorded must be reconciled by someone else');
      if (p?.status === 'SUCCEEDED' && !p.reconciledAt && p.userId === actor.id) throw ownWork('You cannot reconcile a payment on your own booking');
      throw conflict('NOT_RECONCILABLE', 'Only a successful payment that is not yet reconciled can be reconciled');
    }
    await this.audit.log({ actor, action: 'payment.reconciled', targetType: 'Payment', targetId: paymentId });
    return this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { id: true, status: true, reconciledAt: true, reconciledById: true } });
  }

  async refunds(q: { status?: RefundStatus; take: number; skip: number }) {
    const where: Prisma.RefundWhereInput = q.status ? { status: q.status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.refund.findMany({ where, include: { booking: { select: { reference: true, paidPaisa: true, refundedPaisa: true } }, payment: { select: { method: true, txnId: true } } }, orderBy: { createdAt: 'desc' }, take: q.take, skip: q.skip }),
      this.prisma.refund.count({ where }),
    ]);
    return { items, total };
  }

  private async withRefund(id: string, fn: (tx: Tx, refund: Prisma.RefundGetPayload<object>, booking: Booking) => Promise<void>) {
    await this.prisma.$transaction(async (tx) => {
      const found = await tx.refund.findUnique({ where: { id }, select: { bookingId: true } });
      if (!found) throw new NotFoundException('Refund not found');
      // Booking first, then refund: the same lock order as payment settlement.
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${found.bookingId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${id} FOR UPDATE`;
      await fn(tx, await tx.refund.findUniqueOrThrow({ where: { id } }), await tx.booking.findUniqueOrThrow({ where: { id: found.bookingId } }));
    });
    return this.prisma.refund.findUniqueOrThrow({ where: { id } });
  }

  decideRefund(actor: AuthUser, id: string, approve: boolean, note?: string) {
    return this.withRefund(id, async (tx, refund, booking) => {
      if (refund.status !== 'REQUESTED') throw conflict('INVALID_STATE', 'This refund has already been decided');
      // Two people: whoever asked for the refund (or would receive it) cannot be the one to approve it.
      if (refund.requestedById === actor.id) throw ownWork('A refund you requested must be decided by someone else');
      if (booking.userId === actor.id) throw ownWork('You cannot decide a refund on your own booking');
      // Money that was never owed has to go back; it cannot be declined.
      if (!approve && refund.surplus) throw conflict('SURPLUS_REFUND', 'A payment that was not owed must be refunded');
      if (!approve && !note) throw new BadRequestException('A reason is needed to decline a refund');
      await tx.refund.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: actor.id, decisionNote: note } });
      await this.audit.log({ actor, action: approve ? 'refund.approved' : 'refund.rejected', targetType: 'Refund', targetId: id, meta: { amountPaisa: refund.amountPaisa, bookingId: refund.bookingId } }, tx);
      if (!approve) {
        // The customer is the one who needs to know, whoever raised the request.
        await this.notifications.notifyUser(booking.userId, { type: 'refund', title: 'Refund request declined', body: note!, data: { bookingId: refund.bookingId }, email: true }, tx);
      }
    });
  }

  /**
   * Records that the money has actually been sent back (bank transfer reference, or cash).
   * There is no gateway refund API in use, so this is a record of a manual transfer.
   */
  settleRefund(actor: AuthUser, id: string, reference: string) {
    return this.withRefund(id, async (tx, refund, booking) => {
      if (refund.status !== 'APPROVED') throw conflict('INVALID_STATE', 'Only an approved refund can be settled');
      if (booking.userId === actor.id || refund.requestedById === actor.id) throw ownWork('This refund must be settled by someone else');
      if (!refund.surplus) {
        if (booking.refundedPaisa + refund.amountPaisa > booking.paidPaisa) throw conflict('OVER_REFUND', 'This would refund more than was paid');
        await tx.booking.update({ where: { id: booking.id }, data: { refundedPaisa: { increment: refund.amountPaisa } } });
      }
      await tx.refund.update({ where: { id }, data: { status: 'SETTLED', settledRef: reference, settledAt: new Date() } });
      await this.notifications.notifyUser(booking.userId, { type: 'refund', title: 'Refund sent', body: `We have sent your refund of ${rupees(refund.amountPaisa)} for booking ${booking.reference}.`, data: { bookingId: booking.id }, email: true }, tx);
      await this.audit.log({ actor, action: 'refund.settled', targetType: 'Refund', targetId: id, meta: { amountPaisa: refund.amountPaisa, bookingId: booking.id, reference } }, tx);
    });
  }

  // ───────────── customer verification ─────────────

  async documents(q: { status?: ReviewStatus; take: number; skip: number }) {
    const where: Prisma.UserDocumentWhereInput = { status: q.status ?? 'PENDING' };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.userDocument.findMany({ where, include: { user: { select: { id: true, fullName: true, email: true } } }, orderBy: { createdAt: 'asc' }, take: q.take, skip: q.skip }),
      this.prisma.userDocument.count({ where }),
    ]);
    return { items: rows.map(({ fileId, ...d }) => ({ ...d, file: `/api/v1/files/${fileId}` })), total };
  }

  /**
   * A driving licence is only approved with an expiry date the reviewer has read off the
   * document and entered themselves, and that date must be in the future; self-drive checks rely on it.
   */
  async reviewDocument(actor: AuthUser, id: string, approve: boolean, note?: string, expiresOn?: Date) {
    if (!approve && !note) throw new BadRequestException('Say why the document is not accepted');
    const pending = await this.prisma.userDocument.findUnique({ where: { id } });
    if (!pending || pending.status !== 'PENDING') throw conflict('INVALID_STATE', 'This document is not waiting for review');
    if (pending.userId === actor.id) throw ownWork('Your own documents must be reviewed by someone else');
    // The date the customer typed at upload is a claim, not evidence: for a licence the reviewer
    // must enter the date they read on the document itself.
    const expiry = pending.type === 'DRIVING_LICENSE' ? expiresOn : (expiresOn ?? pending.expiresOn);
    if (approve && pending.type === 'DRIVING_LICENSE') {
      if (!expiry) throw new BadRequestException('Enter the expiry date shown on the licence');
      if (expiry <= new Date()) throw new BadRequestException('This licence has expired');
    }
    const res = await this.prisma.userDocument.updateMany({
      // The conditions are repeated here so the decision is atomic with the checks above.
      where: { id, status: 'PENDING', userId: { not: actor.id } },
      data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: actor.id, reviewNote: note ?? null, ...(approve && expiry ? { expiresOn: expiry } : {}) },
    });
    if (res.count === 0) throw conflict('INVALID_STATE', 'This document is not waiting for review');
    const doc = await this.prisma.userDocument.findUniqueOrThrow({ where: { id } });
    await this.notifications.notifyUser(doc.userId, {
      type: 'verification',
      title: approve ? 'Your document was approved' : 'Your document was not accepted',
      body: approve ? 'Thank you. Your document has been verified.' : `Please upload it again. ${note}`,
      email: true,
    });
    await this.audit.log({ actor, action: approve ? 'document.approved' : 'document.rejected', targetType: 'UserDocument', targetId: id, meta: { userId: doc.userId, type: doc.type } });
    return { id: doc.id, status: doc.status, reviewNote: doc.reviewNote, expiresOn: doc.expiresOn };
  }
}
