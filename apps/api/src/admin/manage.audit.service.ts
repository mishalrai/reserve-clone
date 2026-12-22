import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditFilter {
  actorId?: string;
  /** Matches actions that start with this text, e.g. "user." or "payment.succeeded". */
  action?: string;
  targetType?: string;
  targetId?: string;
  from?: Date;
  to?: Date;
}

@Injectable()
export class ManageAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: AuditFilter & { take: number; skip: number }) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.targetType ? { targetType: q.targetType } : {}),
      ...(q.targetId ? { targetId: q.targetId } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.take, skip: q.skip }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total };
  }

  latest(take: number) {
    return this.prisma.auditLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: { id: true, actorId: true, actorRole: true, action: true, targetType: true, targetId: true, createdAt: true },
    });
  }
}
