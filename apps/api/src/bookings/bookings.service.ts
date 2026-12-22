import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Booking, BookingStatus, PaymentMethod, PaymentPlan, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { publicVehicle, serviceTerms } from '../catalog/views';
import { bookingReference } from '../common/crypto';
import { AuthUser } from '../common/decorators';
import { addMinutes, formatKtm } from '../common/time';
import { ENV, Env } from '../config/env';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { amountDueNow, promoDiscount } from '../pricing/pricing';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';
import { QuoteService, TripRequest, vehicleForQuote } from '../search/quote.service';
import { SettingsService } from '../settings/settings.service';
import { customerRefund, RefundQuote } from './cancellation';
import { canTransition, CUSTOMER_CANCELLABLE } from './state';

/** How long an online payment may take after checkout before the vehicle is released. */
export const PAYMENT_WINDOW_MIN = 15;
const MAX_ACTIVE_HOLDS = 2;

export const bookingInclude = {
  vehicle: { include: vehicleForQuote },
  driver: true,
  payments: { orderBy: { createdAt: 'desc' } },
  refunds: { orderBy: { createdAt: 'desc' } },
  events: { orderBy: { createdAt: 'asc' } },
  // Only the code itself: its limits and usage counts are staff information.
  promoCode: { select: { code: true } },
} satisfies Prisma.BookingInclude;

export type FullBooking = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

export interface ConfirmInput {
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  pickupPoint: string;
  dropoffPoint?: string;
  flightNumber?: string;
  notes?: string;
  passengers: number;
  paymentMethod: PaymentMethod;
  paymentPlan: PaymentPlan;
  marketingOptIn?: boolean;
}

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });

@Injectable()
export class BookingsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quotes: QuoteService,
    private readonly settings: SettingsService,
    private readonly promotions: PromotionsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    this.jobs.registerRecurring('bookings.expire', 20_000, () => this.expireDue());
  }

  // ───────────── holds ─────────────

  /**
   * Reserves a vehicle for a few minutes while the customer checks out.
   * The price is fixed here, on the server, and kept as a snapshot on the booking.
   */
  async createHold(user: AuthUser, request: TripRequest, vehicleId: string, idempotencyKey: string): Promise<FullBooking> {
    const existing = await this.prisma.booking.findUnique({
      where: { userId_idempotencyKey: { userId: user.id, idempotencyKey } },
      include: bookingInclude,
    });
    if (existing) return existing;

    const plan = await this.quotes.plan(request);
    const now = new Date();
    const holdExpiresAt = addMinutes(now, plan.settings.holdMinutes);

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        // Locks are always taken in the same order (customer, then vehicle), so they cannot deadlock.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'user:' + user.id}))::text`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'vehicle:' + vehicleId}))::text`;

        const active = await tx.booking.count({ where: { userId: user.id, status: 'HELD', holdExpiresAt: { gt: now } } });
        if (active >= MAX_ACTIVE_HOLDS) throw conflict('TOO_MANY_HOLDS', 'Finish or cancel your open reservations first');
        // Bookings that keep a vehicle without any money paid (cash, or awaiting payment) are capped
        // per customer, so one account cannot take the fleet off the market for free.
        // Open holds count too: every hold can turn into an unpaid booking, so the cap has to be
        // respected before the hold is given, not after.
        const unpaid = await tx.booking.count({
          where: { userId: user.id, paidPaisa: 0, status: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'] }, endAt: { gt: now } },
        });
        if (unpaid + active >= plan.settings.maxUnpaidBookings) {
          throw conflict('TOO_MANY_UNPAID', 'You have several bookings awaiting payment. Complete or cancel one before booking another.');
        }

        await this.releaseExpired(tx, { vehicleId });

        const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId }, include: vehicleForQuote });
        if (!vehicle || !this.quotes.eligible(plan, vehicle)) throw new NotFoundException('Vehicle not available for this request');
        // Priced on the transaction's own connection: while this request holds the vehicle lock it
        // must not wait for another connection that queued requests may be occupying.
        const price = (await this.quotes.price(plan, [vehicle], null, tx)).get(vehicle.id);
        if (!price) throw new NotFoundException('Vehicle not available for this request');

        if (plan.hotDeal) {
          // Re-read under the vehicle lock: the deal may have been withdrawn since the request was planned.
          const deal = await tx.hotDeal.findUnique({ where: { id: plan.hotDeal.id }, select: { status: true } });
          if (deal?.status !== 'ACTIVE') throw conflict('UNAVAILABLE', 'This deal is no longer available');
          const taken = await tx.booking.count({
            where: { hotDealId: plan.hotDeal.id, status: { in: ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'] } },
          });
          if (taken) throw conflict('UNAVAILABLE', 'This deal has just been taken');
        }

        const booking = await tx.booking.create({
          data: {
            reference: bookingReference(),
            userId: user.id,
            vehicleId: vehicle.id,
            serviceType: plan.service,
            status: 'HELD',
            pickupLocationId: plan.pickup.id,
            destinationLocationId: plan.destination?.id,
            pickupAt: request.pickupAt,
            returnAt: request.returnAt,
            endAt: plan.endsAt,
            tourPackageId: plan.tourPackage?.id,
            hourlyPlanId: plan.hourlyPlan?.id,
            hotDealId: plan.hotDeal?.id,
            transportPaisa: price.transportPaisa,
            pickupDropPaisa: price.pickupDropPaisa,
            discountPaisa: price.discountPaisa,
            totalPaisa: price.totalPaisa,
            quote: {
              ...price,
              etaAt: plan.etaAt?.toISOString() ?? null,
              distanceKm: plan.route?.distanceKm ?? null,
              pickupName: plan.pickup.name,
              destinationName: plan.destination?.name ?? null,
              packageTitle: plan.tourPackage?.title ?? null,
              hourlyPlanName: plan.hourlyPlan?.name ?? null,
              quotedAt: now.toISOString(),
            },
            holdExpiresAt,
            idempotencyKey,
            events: { create: { toStatus: 'HELD', actorId: user.id } },
          },
        });
        // The exclusion constraint on this table is what finally decides who gets the vehicle.
        await tx.vehicleAllocation.create({
          data: { vehicleId: vehicle.id, startsAt: plan.startsAt, endsAt: plan.endsAt, kind: 'BOOKING', bookingId: booking.id, expiresAt: holdExpiresAt },
        });
        return booking.id;
      });
      return this.load(id);
    } catch (e) {
      // The same request arrived twice at once: the second insert hits the unique key; hand back the first.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const dup = await this.prisma.booking.findUnique({
          where: { userId_idempotencyKey: { userId: user.id, idempotencyKey } },
          include: bookingInclude,
        });
        if (dup) return dup;
      }
      throw e;
    }
  }

  // ───────────── reads ─────────────

  private async load(id: string, tx: Tx | PrismaService = this.prisma): Promise<FullBooking> {
    return tx.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
  }

  /** Customers only ever reach their own bookings; anything else is reported as not found. */
  async getOwn(user: AuthUser, id: string): Promise<FullBooking> {
    const booking = await this.prisma.booking.findFirst({ where: { id, userId: user.id }, include: bookingInclude });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  async listOwn(user: AuthUser, opts: { includeCancelled: boolean; take: number; skip: number }) {
    const where: Prisma.BookingWhereInput = {
      userId: user.id,
      // Abandoned holds are noise; cancelled trips are shown on request.
      status: { notIn: opts.includeCancelled ? ['EXPIRED', 'HELD'] : ['EXPIRED', 'HELD', 'CANCELLED', 'REJECTED'] },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({ where, include: bookingInclude, orderBy: { pickupAt: 'desc' }, take: opts.take, skip: opts.skip }),
      this.prisma.booking.count({ where }),
    ]);
    return { items, total };
  }

  /** The customer's view. Driver contact appears only once the trip is confirmed. */
  view(b: FullBooking) {
    const showDriver = b.driver && (b.status === 'CONFIRMED' || b.status === 'IN_PROGRESS');
    const quote = b.quote as Record<string, unknown>;
    // A reservation whose time has run out is shown as expired straight away, even in the few
    // seconds before the background job records it. (One awaiting payment is left alone: a
    // payment may still be in flight, and the payment job decides that.)
    const lapsed = b.status === 'HELD' && !!b.holdExpiresAt && b.holdExpiresAt <= new Date();
    return {
      id: b.id,
      reference: b.reference,
      status: lapsed ? 'EXPIRED' : b.status,
      serviceType: b.serviceType,
      pickup: { id: b.pickupLocationId, name: quote.pickupName },
      destination: b.destinationLocationId ? { id: b.destinationLocationId, name: quote.destinationName } : null,
      pickupAt: b.pickupAt,
      returnAt: b.returnAt,
      etaAt: quote.etaAt ?? null,
      tourPackageId: b.tourPackageId,
      packageTitle: quote.packageTitle ?? null,
      hourlyPlanId: b.hourlyPlanId,
      hourlyPlanName: quote.hourlyPlanName ?? null,
      hotDealId: b.hotDealId,
      passengers: b.passengers,
      contact: { name: b.contactName, phone: b.contactPhone, email: b.contactEmail },
      pickupPoint: b.pickupPoint,
      dropoffPoint: b.dropoffPoint,
      flightNumber: b.flightNumber,
      notes: b.notes,
      vehicle: publicVehicle(b.vehicle),
      terms: serviceTerms(b.serviceType),
      price: {
        transportPaisa: b.transportPaisa,
        pickupDropPaisa: b.pickupDropPaisa,
        discountPaisa: b.discountPaisa,
        promoDiscountPaisa: b.promoDiscountPaisa,
        totalPaisa: b.totalPaisa,
        basis: quote.basis,
      },
      /** The promo code applied to this booking, as the customer typed it; null when there is none. */
      promoCode: b.promoCode?.code ?? null,
      payment: {
        method: b.paymentMethod,
        plan: b.paymentPlan,
        duePaisa: b.duePaisa,
        paidPaisa: b.paidPaisa,
        refundedPaisa: b.refundedPaisa,
        balancePaisa: Math.max(0, b.totalPaisa - b.paidPaisa),
      },
      holdExpiresAt: !lapsed && (b.status === 'HELD' || b.status === 'PENDING_PAYMENT') ? b.holdExpiresAt : null,
      driver: showDriver ? { name: b.driver!.fullName, phone: b.driver!.phone } : null,
      refunds: b.refunds.map((r) => ({ id: r.id, amountPaisa: r.amountPaisa, status: r.status, createdAt: r.createdAt })),
      timeline: b.events.map((e) => ({ status: e.toStatus, at: e.createdAt })),
      cancelReason: b.cancelReason,
      createdAt: b.createdAt,
    };
  }

  // ───────────── promo ─────────────

  /**
   * Shows the customer what a code would take off. Nothing is used up until the booking is confirmed.
   * Runs under the same row lock as confirmation, so it can never alter a booking that has
   * already been confirmed in a parallel request.
   */
  async applyPromo(user: AuthUser, id: string, code: string | null): Promise<FullBooking> {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "id" = ${id} AND "userId" = ${user.id} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Booking not found');
      const booking = await tx.booking.findUniqueOrThrow({ where: { id } });
      this.assertOpenHold(booking);
      const before = booking.transportPaisa - booking.discountPaisa + booking.pickupDropPaisa;
      if (code === null) {
        await tx.booking.update({ where: { id }, data: { promoCodeId: null, promoDiscountPaisa: 0, totalPaisa: before } });
        return;
      }
      const promo = await this.promotions.validate(code, user.id, booking.serviceType, before, tx);
      const discount = promoDiscount(before, promo);
      await tx.booking.update({ where: { id }, data: { promoCodeId: promo.id, promoDiscountPaisa: discount, totalPaisa: before - discount } });
    });
    return this.load(id);
  }

  private assertOpenHold(b: Booking): void {
    if (b.status !== 'HELD') throw conflict('NOT_HELD', 'This reservation can no longer be changed');
    if (!b.holdExpiresAt || b.holdExpiresAt <= new Date()) throw conflict('HOLD_EXPIRED', 'Your reservation time ran out. Please search again.');
  }

  // ───────────── confirmation ─────────────

  onlineMethods(): PaymentMethod[] {
    // Card needs a bank gateway, which is not configured; it is not offered until it is.
    return this.env.CONNECTIPS_ENABLED || this.env.PAYMENT_SIMULATOR ? ['CONNECT_IPS'] : [];
  }

  async confirm(user: AuthUser, id: string, input: ConfirmInput): Promise<FullBooking> {
    if (input.paymentMethod !== 'CASH' && !this.onlineMethods().includes(input.paymentMethod)) {
      throw conflict('PAYMENT_METHOD_UNAVAILABLE', 'This payment method is not available');
    }
    const settings = await this.settings.get();
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      // Row lock: two confirmations of the same booking cannot both proceed.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "id" = ${id} AND "userId" = ${user.id} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Booking not found');
      const booking = await tx.booking.findUniqueOrThrow({ where: { id }, include: { vehicle: true } });
      this.assertOpenHold(booking);

      if (input.passengers > booking.vehicle.seats) {
        throw new BadRequestException(`This vehicle seats ${booking.vehicle.seats}`);
      }
      if (booking.serviceType === 'SELF_DRIVE') {
        const licence = await tx.userDocument.findFirst({
          // A licence with no recorded expiry does not count: unknown is not the same as valid.
          where: { userId: user.id, type: 'DRIVING_LICENSE', status: 'APPROVED', expiresOn: { gt: booking.returnAt ?? booking.pickupAt } },
        });
        if (!licence) throw conflict('LICENCE_REQUIRED', 'An approved driving licence is needed for self-drive. Upload yours in your profile.');
      }

      // Re-check the code at the moment it is used, then count the use.
      let promoDiscountPaisa = 0;
      const before = booking.transportPaisa - booking.discountPaisa + booking.pickupDropPaisa;
      if (booking.promoCodeId) {
        const promo = await this.promotions.redeem(tx, booking.promoCodeId, user.id, booking.id, booking.serviceType, before);
        promoDiscountPaisa = promoDiscount(before, promo);
      }
      const totalPaisa = before - promoDiscountPaisa;

      const online = input.paymentMethod !== 'CASH';
      const plan: PaymentPlan = online ? input.paymentPlan : 'FULL';
      const duePaisa = amountDueNow(totalPaisa, input.paymentMethod, plan, settings.advancePercent);
      // A fully discounted booking has nothing to collect online.
      const needsPayment = online && duePaisa > 0;
      const to: BookingStatus = needsPayment ? 'PENDING_PAYMENT' : settings.cashConfirmationRequired && !online ? 'PENDING_CONFIRMATION' : 'CONFIRMED';
      const holdExpiresAt = needsPayment ? addMinutes(now, PAYMENT_WINDOW_MIN) : null;

      await tx.booking.update({
        where: { id },
        data: {
          status: to,
          contactName: input.contactName,
          contactPhone: input.contactPhone,
          contactEmail: input.contactEmail,
          pickupPoint: input.pickupPoint,
          dropoffPoint: input.dropoffPoint,
          flightNumber: input.flightNumber,
          notes: input.notes,
          passengers: input.passengers,
          paymentMethod: input.paymentMethod,
          paymentPlan: plan,
          promoDiscountPaisa,
          totalPaisa,
          duePaisa,
          holdExpiresAt,
          confirmedAt: to === 'CONFIRMED' ? now : null,
          marketingOptIn: !!input.marketingOptIn,
          events: { create: { fromStatus: 'HELD', toStatus: to, actorId: user.id } },
        },
      });
      await tx.vehicleAllocation.update({ where: { bookingId: id }, data: { expiresAt: holdExpiresAt } });
      if (booking.hotDealId) {
        // Only a deal that is still on offer can be booked; a withdrawn one must not come back as BOOKED.
        const claimed = await tx.hotDeal.updateMany({ where: { id: booking.hotDealId, status: 'ACTIVE' }, data: { status: 'BOOKED' } });
        if (claimed.count !== 1) throw conflict('UNAVAILABLE', 'This deal has been withdrawn');
      }
      if (input.marketingOptIn) await tx.user.update({ where: { id: user.id }, data: { marketingOptIn: true } });

      if (to !== 'PENDING_PAYMENT') {
        await this.notifications.notifyUser(
          user.id,
          {
            type: 'booking',
            title: to === 'CONFIRMED' ? `Booking ${booking.reference} confirmed` : `Booking ${booking.reference} received`,
            body:
              to === 'CONFIRMED'
                ? `Your booking for ${formatKtm(booking.pickupAt)} is confirmed.`
                : `We have your booking for ${formatKtm(booking.pickupAt)} and will confirm it shortly. Payment is in cash.`,
            data: { bookingId: id },
            email: true,
            sms: true,
          },
          tx,
        );
      }
    });
    return this.load(id);
  }

  // ───────────── cancellation ─────────────

  async cancellationQuote(user: AuthUser, id: string): Promise<RefundQuote & { allowed: boolean }> {
    const booking = await this.getOwn(user, id);
    const settings = await this.settings.get();
    const quote = customerRefund({
      paidPaisa: booking.paidPaisa,
      alreadyRefundedPaisa: booking.refundedPaisa,
      plan: booking.paymentPlan,
      pickupAt: booking.pickupAt,
      now: new Date(),
      rules: settings,
    });
    return { ...quote, allowed: CUSTOMER_CANCELLABLE.includes(booking.status) && booking.pickupAt > new Date() };
  }

  async cancelOwn(user: AuthUser, id: string, reason: string): Promise<FullBooking> {
    const settings = await this.settings.get();
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "id" = ${id} AND "userId" = ${user.id} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Booking not found');
      const booking = await tx.booking.findUniqueOrThrow({ where: { id } });
      if (!CUSTOMER_CANCELLABLE.includes(booking.status)) throw conflict('NOT_CANCELLABLE', 'This booking can no longer be cancelled');
      const now = new Date();
      if (booking.status !== 'HELD' && booking.pickupAt <= now) throw conflict('NOT_CANCELLABLE', 'The pickup time has passed');

      const quote = customerRefund({
        paidPaisa: booking.paidPaisa,
        alreadyRefundedPaisa: booking.refundedPaisa,
        plan: booking.paymentPlan,
        pickupAt: booking.pickupAt,
        now,
        rules: settings,
      });
      await this.close(tx, booking, 'CANCELLED', { actorId: user.id, reason, refundPaisa: quote.refundPaisa, refundReason: `Customer cancellation: ${quote.rule}` });
      if (booking.status !== 'HELD') {
        await this.notifications.notifyUser(
          user.id,
          {
            type: 'booking',
            title: `Booking ${booking.reference} cancelled`,
            body: quote.refundPaisa > 0 ? `Your booking is cancelled. A refund of Rs. ${(quote.refundPaisa / 100).toFixed(2)} has been requested.` : 'Your booking is cancelled.',
            data: { bookingId: id },
            email: true,
          },
          tx,
        );
      }
    });
    return this.load(id);
  }

  /**
   * Ends a booking (cancelled, rejected, expired or no-show): frees the vehicle, reopens a hot deal,
   * gives back a promo use, and raises a refund request when money is owed.
   * The caller must hold the booking's row lock.
   */
  async close(
    tx: Tx,
    booking: Booking,
    to: Extract<BookingStatus, 'CANCELLED' | 'REJECTED' | 'EXPIRED' | 'NO_SHOW'>,
    opts: { actorId?: string; reason?: string; refundPaisa?: number; refundReason?: string } = {},
  ): Promise<void> {
    if (!canTransition(booking.status, to)) throw conflict('INVALID_TRANSITION', `A ${booking.status} booking cannot become ${to}`);
    const now = new Date();
    await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: to,
        holdExpiresAt: null,
        ...(to === 'CANCELLED' || to === 'REJECTED' ? { cancelledAt: now, cancelReason: opts.reason, cancelledById: opts.actorId } : {}),
        events: { create: { fromStatus: booking.status, toStatus: to, actorId: opts.actorId, note: opts.reason } },
      },
    });
    await tx.vehicleAllocation.updateMany({ where: { bookingId: booking.id }, data: { active: false } });
    // Payments still open at the gateway are no longer wanted. If one succeeds anyway, verification refunds it.
    await tx.payment.updateMany({ where: { bookingId: booking.id, status: 'INITIATED' }, data: { status: 'CANCELLED', failureReason: `Booking ${to.toLowerCase()}` } });
    if (booking.hotDealId) {
      await tx.hotDeal.updateMany({ where: { id: booking.hotDealId, status: 'BOOKED' }, data: { status: 'ACTIVE' } });
    }
    if (booking.promoCodeId) await this.promotions.release(tx, booking.id);

    const refundPaisa = Math.min(opts.refundPaisa ?? 0, booking.paidPaisa - booking.refundedPaisa);
    if (refundPaisa > 0) {
      const payment = await tx.payment.findFirst({ where: { bookingId: booking.id, status: 'SUCCEEDED' }, orderBy: { createdAt: 'desc' } });
      await tx.refund.create({
        data: {
          bookingId: booking.id,
          paymentId: payment?.id,
          amountPaisa: refundPaisa,
          reason: opts.refundReason ?? opts.reason ?? to,
          requestedById: opts.actorId ?? booking.userId,
        },
      });
    }
  }

  // ───────────── expiry ─────────────

  /**
   * Frees vehicles whose hold or payment window has run out.
   * Bookings with a payment still open at the gateway are left alone: the payment job settles those first,
   * so a customer who did pay is never expired by a timer.
   */
  private async releaseExpired(tx: Tx, scope: { vehicleId?: string } = {}): Promise<number> {
    const now = new Date();
    const due = await tx.booking.findMany({
      where: {
        status: { in: ['HELD', 'PENDING_PAYMENT'] },
        holdExpiresAt: { lte: now },
        payments: { none: { status: 'INITIATED' } },
        ...(scope.vehicleId ? { vehicleId: scope.vehicleId } : {}),
      },
      take: 200,
    });
    for (const b of due) {
      const locked = await tx.$queryRaw<{ status: BookingStatus }[]>`
        SELECT "status" FROM "Booking" WHERE "id" = ${b.id} AND "status" IN ('HELD', 'PENDING_PAYMENT') AND "holdExpiresAt" <= timezone('UTC', now()) FOR UPDATE SKIP LOCKED`;
      if (!locked.length) continue;
      await this.close(tx, { ...b, status: locked[0].status }, 'EXPIRED', { reason: 'Reservation time ran out' });
    }
    return due.length;
  }

  async expireDue(): Promise<number> {
    return this.prisma.$transaction((tx) => this.releaseExpired(tx));
  }

  // ───────────── payment hooks ─────────────

  /**
   * Applies an online payment to its booking. Called by the payments module inside its
   * transaction, with the booking row locked.
   *
   * Only money that is actually owed is credited: the amount still due on a booking that is
   * waiting for payment. Anything else — a second successful attempt, or money arriving after
   * the booking was confirmed, cancelled or expired — is surplus. Surplus never enters the
   * booking's paid figure (so it cannot distort cancellation refunds) and must be returned in full.
   */
  async applyPayment(tx: Tx, bookingId: string, amountPaisa: number, actorId?: string): Promise<{ creditedPaisa: number; surplusPaisa: number }> {
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    const owed = booking.status === 'PENDING_PAYMENT' ? Math.max(0, booking.duePaisa - booking.paidPaisa) : 0;
    const creditedPaisa = Math.min(amountPaisa, owed);
    const surplusPaisa = amountPaisa - creditedPaisa;
    if (creditedPaisa === 0) return { creditedPaisa, surplusPaisa };

    const paidPaisa = booking.paidPaisa + creditedPaisa;
    const settled = paidPaisa >= booking.duePaisa;
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        paidPaisa,
        ...(settled
          ? {
              status: 'CONFIRMED',
              confirmedAt: new Date(),
              holdExpiresAt: null,
              events: { create: { fromStatus: 'PENDING_PAYMENT', toStatus: 'CONFIRMED', actorId, note: 'Payment received' } },
            }
          : {}),
      },
    });
    if (settled) {
      await tx.vehicleAllocation.update({ where: { bookingId }, data: { expiresAt: null } });
      await this.notifications.notifyUser(
        booking.userId,
        {
          type: 'booking',
          title: `Booking ${booking.reference} confirmed`,
          body: `We received Rs. ${(creditedPaisa / 100).toFixed(2)}. Your booking for ${formatKtm(booking.pickupAt)} is confirmed.`,
          data: { bookingId },
          email: true,
          sms: true,
        },
        tx,
      );
    }
    return { creditedPaisa, surplusPaisa };
  }

  assertOwnerOrThrow(booking: { userId: string }, user: AuthUser): void {
    if (booking.userId !== user.id) throw new ForbiddenException();
  }
}
