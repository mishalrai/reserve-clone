import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    // Requests that queue for the same vehicle or booking wait for each other on purpose. Prisma's
    // defaults (2 s to get a connection, 5 s to finish) turn that queue into errors on a small or
    // busy server, so a customer who merely lost a race would see a failure instead of "unavailable".
    super({ transactionOptions: { maxWait: 15_000, timeout: 30_000 } });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
