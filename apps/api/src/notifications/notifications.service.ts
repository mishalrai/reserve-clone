import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { DeliveryChannel, Prisma } from '@prisma/client';
import { ENV, Env } from '../config/env';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { HttpSmsDriver, LogDriver, MessageDriver, SmtpDriver } from './drivers';

const DELIVER = 'notification.deliver';

export interface UserNotice {
  type: string;
  title: string;
  body: string;
  data?: Prisma.InputJsonValue;
  /** Also send by email and/or SMS when the user has that contact. */
  email?: boolean;
  sms?: boolean;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly email: MessageDriver;
  private readonly sms: MessageDriver;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.email = env.EMAIL_DRIVER === 'smtp' ? new SmtpDriver(env) : new LogDriver();
    this.sms = env.SMS_DRIVER === 'http' ? new HttpSmsDriver(env) : new LogDriver();
  }

  onModuleInit(): void {
    this.jobs.register(DELIVER, (payload: { id: string; sensitive?: boolean }) => this.deliver(payload.id, !!payload.sensitive));
  }

  /** In-app notification plus optional email/SMS, all inside the caller's transaction. */
  async notifyUser(userId: string, notice: UserNotice, tx: Tx | PrismaService = this.prisma): Promise<void> {
    await tx.notification.create({
      data: { userId, type: notice.type, title: notice.title, body: notice.body, data: notice.data },
    });
    if (!notice.email && !notice.sms) return;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true, phone: true, phoneVerifiedAt: true } });
    if (!user) return;
    if (notice.email) await this.send('EMAIL', user.email, notice.body, { subject: notice.title, tx });
    if (notice.sms && user.phone && user.phoneVerifiedAt) await this.send('SMS', user.phone, `${notice.title}: ${notice.body}`, { tx });
  }

  /**
   * Queues one message. `sensitive` marks content such as one-time codes: once a real provider
   * has accepted it, the stored body is erased.
   */
  async send(
    channel: DeliveryChannel,
    recipient: string,
    body: string,
    opts: { subject?: string; sensitive?: boolean; tx?: Tx | PrismaService } = {},
  ): Promise<void> {
    const tx = opts.tx ?? this.prisma;
    const row = await tx.notificationDelivery.create({
      data: { channel, recipient, subject: opts.subject, body },
    });
    await this.jobs.enqueue(DELIVER, { id: row.id, sensitive: !!opts.sensitive }, { tx: tx as Tx });
  }

  private async deliver(id: string, sensitive: boolean): Promise<void> {
    const row = await this.prisma.notificationDelivery.findUnique({ where: { id } });
    if (!row || row.status === 'SENT') return;
    const driver = row.channel === 'EMAIL' ? this.email : this.sms;
    try {
      await driver.send({ to: row.recipient, subject: row.subject ?? undefined, body: row.body });
    } catch (e) {
      await this.prisma.notificationDelivery.update({
        where: { id },
        data: { status: 'FAILED', error: (e instanceof Error ? e.message : String(e)).slice(0, 500), provider: driver.name },
      });
      throw e; // the queue retries with backoff
    }
    await this.prisma.notificationDelivery.update({
      where: { id },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        provider: driver.name,
        error: null,
        ...(sensitive && driver.name !== 'log' ? { body: '[removed after delivery]' } : {}),
      },
    });
  }

  list(userId: string, opts: { unreadOnly?: boolean; take: number; skip: number }) {
    const where = { userId, ...(opts.unreadOnly ? { readAt: null } : {}) };
    return this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: opts.take, skip: opts.skip }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
  }

  async markRead(userId: string, id?: string): Promise<number> {
    const res = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(id ? { id } : {}) },
      data: { readAt: new Date() },
    });
    return res.count;
  }
}
