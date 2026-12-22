import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';
import type { AuthUser } from '../common/decorators';

export interface AuditEntry {
  actor?: Pick<AuthUser, 'id' | 'role'> | null;
  action: string;
  targetType?: string;
  targetId?: string;
  ip?: string;
  meta?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass the transaction client so the audit row commits or rolls back with the change it describes. */
  async log(entry: AuditEntry, tx: Tx | PrismaService = this.prisma): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorId: entry.actor?.id,
        actorRole: entry.actor?.role,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        ip: entry.ip,
        meta: entry.meta,
      },
    });
  }
}
