import { ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Payment, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { AuditService } from '../audit/audit.service';
import { BookingsService } from '../bookings/bookings.service';
import { AuthUser } from '../common/decorators';
import { ktmParts } from '../common/time';
import { ENV, Env } from '../config/env';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildPaymentForm, buildValidationRequest, ConnectIpsConfig, ConnectIpsTransport, HttpConnectIpsTransport, parseValidation } from './connectips';
import { PaymentSimulator } from './simulator.service';

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });

/** Each attempt has to be re-checked with the bank for a while, so attempts per booking are bounded. */
const MAX_ATTEMPTS_PER_BOOKING = 5;

const TXN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newTxnId = (): string => 'T' + Array.from(randomBytes(17), (b) => TXN_ALPHABET[b % TXN_ALPHABET.length]).join('');

export interface PaymentRedirect {
  paymentId: string;
  txnId: string;
  amountPaisa: number;
  /** The browser must POST these fields to this URL. */
  redirect: { url: string; method: 'POST'; fields: Record<string, string> };
}

@Injectable()
export class PaymentsService implements OnModuleInit {
  private readonly logger = new Logger('Payments');
  private readonly config: ConnectIpsConfig | null;
  private readonly transport: ConnectIpsTransport | null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly simulator: PaymentSimulator,
    @Inject(ENV) private readonly env: Env,
  ) {
    if (env.CONNECTIPS_ENABLED) {
      this.config = {
        baseUrl: env.CONNECTIPS_BASE_URL,
        merchantId: env.CONNECTIPS_MERCHANT_ID!,
        appId: env.CONNECTIPS_APP_ID!,
        appName: env.CONNECTIPS_APP_NAME!,
        appPassword: env.CONNECTIPS_APP_PASSWORD!,
        privateKeyPem: readFileSync(env.CONNECTIPS_PRIVATE_KEY_PATH!, 'utf8'),
      };
      this.transport = new HttpConnectIpsTransport();
    } else if (env.PAYMENT_SIMULATOR) {
      // The simulator's pages are reached through the web origin, like the rest of the API.
      this.config = { ...simulator.config, baseUrl: `${env.WEB_ORIGIN}${simulator.config.baseUrl}` };
      this.transport = simulator;
    } else {
      this.config = null;
      this.transport = null;
    }
  }

  onModuleInit(): void {
    this.jobs.registerRecurring('payments.reverify', 60_000, () => this.reverifyOpen());
  }

  /**
   * Starts an online payment for a booking that is waiting for one. The amount always comes
   * from the booking; nothing about it is taken from the request.
   */
  async start(user: AuthUser, bookingId: string, idempotencyKey: string): Promise<PaymentRedirect> {
    if (!this.config) throw conflict('PAYMENT_METHOD_UNAVAILABLE', 'Online payment is not available');
    const cfg = this.config;

    const payment = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} AND "userId" = ${user.id} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Booking not found');
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });

      const key = `${user.id}:${idempotencyKey}`;
      const same = await tx.payment.findUnique({ where: { idempotencyKey: key } });
      if (same && same.bookingId !== bookingId) throw conflict('IDEMPOTENCY_MISMATCH', 'This key was used for a different booking');

      // The same checks apply to a repeated request: a signed form is only ever handed out for
      // an attempt that is still open on a booking that is still waiting for payment.
      if (booking.status !== 'PENDING_PAYMENT' || booking.paymentMethod !== 'CONNECT_IPS') {
        throw conflict('NOT_PAYABLE', 'This booking is not waiting for an online payment');
      }
      if (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date()) throw conflict('HOLD_EXPIRED', 'The payment window has closed. Please search again.');
      const amountPaisa = booking.duePaisa - booking.paidPaisa;
      if (amountPaisa <= 0) throw conflict('NOT_PAYABLE', 'Nothing is due on this booking');
      if (same) {
        if (same.status !== 'INITIATED') throw conflict('PAYMENT_CLOSED', 'This payment attempt is closed. Start a new one.');
        return same;
      }
      const attempts = await tx.payment.count({ where: { bookingId } });
      if (attempts >= MAX_ATTEMPTS_PER_BOOKING) throw conflict('TOO_MANY_ATTEMPTS', 'Too many payment attempts for this booking. Please contact support.');

      // Only one attempt is open at a time. An earlier one may still complete at the bank; it is
      // kept as cancelled and still checked later, and refunded if it turns out to have succeeded.
      await tx.payment.updateMany({ where: { bookingId, status: 'INITIATED' }, data: { status: 'CANCELLED', failureReason: 'Superseded by a new attempt' } });
      return tx.payment.create({
        data: { bookingId, userId: user.id, method: 'CONNECT_IPS', amountPaisa, txnId: newTxnId(), idempotencyKey: key },
      });
    });

    const booking = await this.prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { reference: true } });
    const p = ktmParts(payment.createdAt);
    const form = buildPaymentForm(cfg, {
      txnId: payment.txnId,
      date: { day: p.day, month: p.month, year: p.year },
      amountPaisa: payment.amountPaisa,
      referenceId: booking.reference,
      remarks: 'Vehicle booking',
      particulars: booking.reference,
    });
    return { paymentId: payment.id, txnId: payment.txnId, amountPaisa: payment.amountPaisa, redirect: { url: form.url, method: 'POST', fields: form.fields } };
  }

  /** The customer's browser has come back from the bank. What it says is ignored; the bank is asked. */
  async verifyForUser(user: AuthUser, txnId: string) {
    const payment = await this.prisma.payment.findFirst({ where: { txnId, userId: user.id } });
    if (!payment) throw new NotFoundException('Payment not found');
    const settled = await this.settle(payment.id);
    return { paymentId: settled.id, status: settled.status, bookingId: settled.bookingId, amountPaisa: settled.amountPaisa };
  }

  /**
   * Asks the gateway about a payment and applies the answer exactly once.
   * Safe to call any number of times, from the return page and from the background job alike.
   *
   * Only a confirmed success is final. "Failed", "expired" and "cancelled" can all be overtaken
   * by the customer completing the payment at the bank afterwards, so those states are asked
   * about again and a later success is still credited (or refunded if the booking has ended).
   */
  async settle(paymentId: string): Promise<Payment> {
    const before = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (before.method !== 'CONNECT_IPS' || !this.config || !this.transport) return before;
    if (before.status === 'SUCCEEDED') return before;

    let result;
    try {
      result = parseValidation(await this.transport.validate(buildValidationRequest(this.config, before.txnId, before.amountPaisa)));
    } catch (e) {
      // Not knowing is not the same as failing: leave it open and try again later.
      this.logger.warn(`validation unavailable for ${before.txnId}: ${e instanceof Error ? e.message : e}`);
      return before;
    }

    return this.prisma.$transaction(async (tx) => {
      // Booking first, then payment: the same order everywhere, so concurrent settlements queue up.
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${before.bookingId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (payment.status === 'SUCCEEDED') return payment;
      const raw = result.raw as Prisma.InputJsonValue;

      if (result.status === 'PENDING') {
        return tx.payment.update({ where: { id: paymentId }, data: { raw } });
      }
      if (result.status === 'FAILED') {
        // An attempt that was cancelled or timed out keeps that label; only an open one becomes "failed".
        if (payment.status !== 'INITIATED') return tx.payment.update({ where: { id: paymentId }, data: { raw, verifiedAt: new Date() } });
        return tx.payment.update({
          where: { id: paymentId },
          data: { status: 'FAILED', failureReason: String(result.raw.statusDesc ?? 'Declined').slice(0, 200), raw, verifiedAt: new Date() },
        });
      }
      if (result.amountPaisa !== payment.amountPaisa) {
        await this.audit.log(
          { action: 'payment.amount_mismatch', targetType: 'Payment', targetId: paymentId, meta: { expected: payment.amountPaisa, reported: result.amountPaisa } },
          tx,
        );
        return tx.payment.update({
          where: { id: paymentId },
          data: { status: 'FAILED', failureReason: 'Amount confirmed by the bank does not match', raw, verifiedAt: new Date() },
        });
      }

      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'SUCCEEDED', providerRef: result.providerRef, raw, verifiedAt: new Date(), failureReason: null },
      });
      const { creditedPaisa, surplusPaisa } = await this.bookings.applyPayment(tx, payment.bookingId, payment.amountPaisa);
      if (surplusPaisa > 0) {
        await tx.refund.create({
          data: {
            bookingId: payment.bookingId,
            paymentId,
            amountPaisa: surplusPaisa,
            surplus: true,
            reason: 'Payment received that was not owed (duplicate, or after the booking had closed)',
            requestedById: payment.userId,
          },
        });
      }
      await this.audit.log(
        { action: 'payment.succeeded', targetType: 'Payment', targetId: paymentId, meta: { bookingId: payment.bookingId, amountPaisa: payment.amountPaisa, creditedPaisa, surplusPaisa } },
        tx,
      );
      return updated;
    });
  }

  /**
   * Background sweep: settles payments whose customer never came back, gives up on ones that
   * stay unanswered, and keeps re-checking unsuccessful attempts for two hours in case the
   * money moved after all.
   */
  async reverifyOpen(): Promise<void> {
    const now = Date.now();
    // Open attempts first, with their own budget, so re-checks of old attempts can never crowd them out.
    const initiated = await this.prisma.payment.findMany({
      where: { method: 'CONNECT_IPS', status: 'INITIATED', createdAt: { lt: new Date(now - 60_000) } },
      take: 100,
      orderBy: { createdAt: 'asc' },
    });
    for (const p of initiated) {
      const settled = await this.settle(p.id);
      if (settled.status === 'INITIATED' && p.createdAt.getTime() < now - 30 * 60_000) {
        await this.prisma.payment.updateMany({ where: { id: p.id, status: 'INITIATED' }, data: { status: 'EXPIRED', failureReason: 'No confirmation from the bank' } });
      }
    }
    // Least recently checked first, so every attempt gets its turn.
    const closed = await this.prisma.payment.findMany({
      where: {
        method: 'CONNECT_IPS',
        status: { in: ['CANCELLED', 'FAILED', 'EXPIRED'] },
        createdAt: { gt: new Date(now - 2 * 3_600_000) },
        updatedAt: { lt: new Date(now - 10 * 60_000) },
      },
      take: 50,
      orderBy: { updatedAt: 'asc' },
    });
    for (const p of closed) {
      const settled = await this.settle(p.id);
      if (settled.status !== 'SUCCEEDED') await this.prisma.payment.update({ where: { id: p.id }, data: { updatedAt: new Date() } });
    }
  }

  listForBooking(user: AuthUser, bookingId: string) {
    return this.prisma.payment.findMany({
      where: { bookingId, userId: user.id },
      select: { id: true, method: true, status: true, amountPaisa: true, createdAt: true, verifiedAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}
