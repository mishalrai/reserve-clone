import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PromoType, ServiceType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_PAISA } from './manage.util';

interface Page {
  take: number;
  skip: number;
}

export interface PromoInput {
  code: string;
  description: string;
  type: PromoType;
  value: number;
  maxDiscountPaisa?: number | null;
  minAmountPaisa?: number;
  startsAt: Date;
  endsAt: Date;
  usageLimit?: number | null;
  perUserLimit?: number;
  serviceTypes?: ServiceType[];
}

export type PromoPatch = Partial<PromoInput> & { isActive?: boolean };

function checkValue(type: PromoType, value: number, maxDiscountPaisa: number | null | undefined): void {
  if (!Number.isInteger(value) || value < 1) throw new BadRequestException('value must be a whole number above zero');
  if (type === 'PERCENT' && value > 100) throw new BadRequestException('A percentage discount must be between 1 and 100');
  if (type === 'FIXED' && value > MAX_PAISA) throw new BadRequestException('The fixed discount is too large');
  if (type === 'FIXED' && maxDiscountPaisa != null) throw new BadRequestException('maxDiscountPaisa applies to percentage discounts only');
}

@Injectable()
export class ManagePromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: Page & { search?: string; isActive?: boolean }) {
    const where: Prisma.PromoCodeWhereInput = {
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.search ? { OR: [{ code: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.promoCode.findMany({ where, include: { _count: { select: { redemptions: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.promoCode.count({ where }),
    ]);
    return { items: rows.map(({ _count, ...p }) => ({ ...p, redemptionCount: _count.redemptions })), total };
  }

  async create(actor: AuthUser, data: PromoInput) {
    checkValue(data.type, data.value, data.maxDiscountPaisa);
    if (data.endsAt <= data.startsAt) throw new BadRequestException('The code must end after it starts');
    if (data.endsAt <= new Date()) throw new BadRequestException('The code would already have ended');
    const promo = await this.prisma.promoCode.create({ data: { ...data, serviceTypes: [...new Set(data.serviceTypes ?? [])] } });
    await this.audit.log({ actor, action: 'promo.created', targetType: 'PromoCode', targetId: promo.id, meta: { code: promo.code, type: promo.type, value: promo.value } });
    return { ...promo, redemptionCount: 0 };
  }

  async update(actor: AuthUser, id: string, patch: PromoPatch) {
    return this.prisma.$transaction(async (tx) => {
      // The lock a redemption takes: "has this code been used" cannot change under the check below.
      await tx.$queryRaw`SELECT "id" FROM "PromoCode" WHERE "id" = ${id} FOR UPDATE`;
      const current = await tx.promoCode.findUnique({ where: { id }, include: { _count: { select: { redemptions: true } } } });
      if (!current) throw new NotFoundException('Promo code not found');
      const redeemed = current.usedCount > 0 || current._count.redemptions > 0;
      const changesIdentity = (patch.code !== undefined && patch.code !== current.code) || (patch.type !== undefined && patch.type !== current.type);
      if (redeemed && changesIdentity) {
        throw new ConflictException({ statusCode: 409, code: 'PROMO_REDEEMED', message: 'The code and type cannot change once the promo has been used' });
      }
      const type = patch.type ?? current.type;
      const maxDiscount = patch.maxDiscountPaisa === undefined ? current.maxDiscountPaisa : patch.maxDiscountPaisa;
      checkValue(type, patch.value ?? current.value, maxDiscount);
      if ((patch.endsAt ?? current.endsAt) <= (patch.startsAt ?? current.startsAt)) throw new BadRequestException('The code must end after it starts');
      if (patch.usageLimit != null && patch.usageLimit < current.usedCount) throw new BadRequestException('The usage limit cannot be below the number of times the code has been used');
      const promo = await tx.promoCode.update({
        where: { id },
        data: { ...patch, ...(patch.serviceTypes ? { serviceTypes: [...new Set(patch.serviceTypes)] } : {}) },
      });
      await this.audit.log({ actor, action: 'promo.updated', targetType: 'PromoCode', targetId: id, meta: { fields: Object.keys(patch) } }, tx);
      return { ...promo, redemptionCount: current._count.redemptions };
    });
  }

  async deactivate(actor: AuthUser, id: string) {
    const current = await this.prisma.promoCode.findUnique({ where: { id }, include: { _count: { select: { redemptions: true } } } });
    if (!current) throw new NotFoundException('Promo code not found');
    const promo = await this.prisma.promoCode.update({ where: { id }, data: { isActive: false } });
    await this.audit.log({ actor, action: 'promo.deactivated', targetType: 'PromoCode', targetId: id });
    return { ...promo, redemptionCount: current._count.redemptions };
  }

  /** Who used a code and on which booking. Customers are given by id; their details live behind users.view. */
  async redemptions(id: string, q: Page) {
    if (!(await this.prisma.promoCode.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Promo code not found');
    const where = { promoCodeId: id };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.promoRedemption.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.promoRedemption.count({ where }),
    ]);
    const bookings = await this.prisma.booking.findMany({
      where: { id: { in: rows.map((r) => r.bookingId) } },
      select: { id: true, reference: true, status: true, promoDiscountPaisa: true, totalPaisa: true },
    });
    const byId = new Map(bookings.map((b) => [b.id, b]));
    return {
      items: rows.map((r) => ({ id: r.id, userId: r.userId, bookingId: r.bookingId, createdAt: r.createdAt, booking: byId.get(r.bookingId) ?? null })),
      total,
    };
  }
}
