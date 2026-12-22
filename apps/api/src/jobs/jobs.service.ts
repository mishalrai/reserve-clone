import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Job, Prisma } from '@prisma/client';
import { ENV, Env } from '../config/env';
import { PrismaService, Tx } from '../prisma/prisma.service';

type Handler = (payload: any, job: Job) => Promise<void>;

/**
 * Database-backed queue. Jobs are enqueued with the caller's transaction so a job exists
 * exactly when the change that needs it has committed. Workers claim rows with SKIP LOCKED,
 * so several API instances can run workers side by side.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<string, Handler>();
  private readonly recurring: { name: string; everyMs: number; fn: () => Promise<unknown> }[] = [];
  private timers: NodeJS.Timeout[] = [];
  private draining = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  register(type: string, handler: Handler): void {
    this.handlers.set(type, handler);
  }

  /** A task every instance runs on a timer; it must be safe to run concurrently and repeatedly. */
  registerRecurring(name: string, everyMs: number, fn: () => Promise<unknown>): void {
    this.recurring.push({ name, everyMs, fn });
  }

  async enqueue(
    type: string,
    payload: Prisma.InputJsonValue,
    opts: { runAt?: Date; maxAttempts?: number; tx?: Tx } = {},
  ): Promise<void> {
    await (opts.tx ?? this.prisma).job.create({
      data: { type, payload, runAt: opts.runAt ?? new Date(), maxAttempts: opts.maxAttempts ?? 5 },
    });
  }

  onApplicationBootstrap(): void {
    if (!this.env.WORKER_ENABLED) return;
    this.timers.push(setInterval(() => void this.drain().catch((e) => this.logger.error(e)), 1000));
    for (const task of this.recurring) {
      this.timers.push(
        setInterval(() => void task.fn().catch((e) => this.logger.error(`${task.name}: ${e}`)), task.everyMs),
      );
    }
    for (const t of this.timers) t.unref();
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearInterval(t);
  }

  /** Runs every due job once. Returns how many ran. Also used directly by tests. */
  async drain(limit = 20): Promise<number> {
    if (this.draining) return 0;
    this.draining = true;
    try {
      let total = 0;
      for (;;) {
        const jobs = await this.claim(limit);
        if (!jobs.length) return total;
        await Promise.all(jobs.map((j) => this.run(j)));
        total += jobs.length;
      }
    } finally {
      this.draining = false;
    }
  }

  async runRecurring(): Promise<void> {
    for (const task of this.recurring) await task.fn();
  }

  private claim(limit: number): Promise<Job[]> {
    // Also reclaims jobs whose worker died mid-run (locked for more than five minutes).
    return this.prisma.$queryRaw<Job[]>`
      UPDATE "Job" SET "status" = 'RUNNING', "lockedAt" = timezone('UTC', now()), "attempts" = "attempts" + 1
      WHERE "id" IN (
        SELECT "id" FROM "Job"
        WHERE ("status" = 'PENDING' AND "runAt" <= timezone('UTC', now()))
           OR ("status" = 'RUNNING' AND "lockedAt" < timezone('UTC', now()) - interval '5 minutes')
        ORDER BY "runAt"
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *`;
  }

  private async run(job: Job): Promise<void> {
    const handler = this.handlers.get(job.type);
    try {
      if (!handler) throw new Error(`No handler for job type ${job.type}`);
      await handler(job.payload, job);
      await this.prisma.job.update({ where: { id: job.id }, data: { status: 'DONE', finishedAt: new Date() } });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const exhausted = job.attempts >= job.maxAttempts;
      // Exponential backoff: 30s, 1m, 2m, 4m...
      const delayMs = 30_000 * 2 ** (job.attempts - 1);
      await this.prisma.job.update({
        where: { id: job.id },
        data: exhausted
          ? { status: 'FAILED', lastError: message.slice(0, 1000), finishedAt: new Date() }
          : { status: 'PENDING', lastError: message.slice(0, 1000), runAt: new Date(Date.now() + delayMs) },
      });
      this.logger.warn(`job ${job.type} ${job.id} failed (attempt ${job.attempts}): ${message}`);
    }
  }
}
