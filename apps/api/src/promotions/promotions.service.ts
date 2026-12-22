import { BadRequestException, Injectable } from '@nestjs/common';
import { PromoCode, ServiceType } from '@prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';

const reject = (message: string) => new BadRequestException({ statusCode: 400, code: 'PROMO_INVALID', message });

@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}

  private check(promo: PromoCode | null, service: ServiceType, amountPaisa: number, usedByUser: number, now = new Date()): PromoCode {
    // One message for "does not exist", "inactive" and "not started": codes should not be discoverable by probing.
    if (!promo || !promo.isActive || promo.startsAt > now) throw reject('This promo code is not valid');
    if (promo.endsAt <= now) throw reject('This promo code has expired');
    if (promo.serviceTypes.length && !promo.serviceTypes.includes(service)) throw reject('This promo code does not apply to this service');
    if (amountPaisa < promo.minAmountPaisa) throw reject(`This promo code needs a booking of at least Rs. ${promo.minAmountPaisa / 100}`);
    if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) throw reject('This promo code has been fully used');
    if (usedByUser >= promo.perUserLimit) throw reject('You have already used this promo code');
    return promo;
  }

  /** Checks a code for a customer and booking without using it. */
  async validate(code: string, userId: string, service: ServiceType, amountPaisa: number, tx: Tx | PrismaService = this.prisma): Promise<PromoCode> {
    const promo = await tx.promoCode.findUnique({ where: { code: code.trim().toUpperCase() } });
    const used = promo ? await tx.promoRedemption.count({ where: { promoCodeId: promo.id, userId } }) : 0;
    return this.check(promo, service, amountPaisa, used);
  }

  /**
   * Uses the code for a booking. The promo row is locked, so the usage limit and the per-customer
   * limit hold even when many bookings confirm at once.
   */
  async redeem(tx: Tx, promoCodeId: string, userId: string, bookingId: string, service: ServiceType, amountPaisa: number): Promise<PromoCode> {
    await tx.$queryRaw`SELECT "id" FROM "PromoCode" WHERE "id" = ${promoCodeId} FOR UPDATE`;
    const promo = await tx.promoCode.findUnique({ where: { id: promoCodeId } });
    const used = await tx.promoRedemption.count({ where: { promoCodeId, userId } });
    const valid = this.check(promo, service, amountPaisa, used);
    await tx.promoRedemption.create({ data: { promoCodeId, userId, bookingId } });
    await tx.promoCode.update({ where: { id: promoCodeId }, data: { usedCount: { increment: 1 } } });
    return valid;
  }

  /** Gives a use back when the booking it was spent on does not go ahead. */
  async release(tx: Tx, bookingId: string): Promise<void> {
    const redemption = await tx.promoRedemption.findUnique({ where: { bookingId } });
    if (!redemption) return;
    await tx.promoRedemption.delete({ where: { id: redemption.id } });
    await tx.promoCode.updateMany({ where: { id: redemption.promoCodeId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
  }
}
