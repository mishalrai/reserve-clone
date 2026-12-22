import { Global, Module } from '@nestjs/common';
import { LOG_STREAM } from '../common/logging';
import { ENV, loadEnv } from '../config/env';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, { provide: ENV, useFactory: () => loadEnv() }, { provide: LOG_STREAM, useValue: null }],
  exports: [PrismaService, ENV, LOG_STREAM],
})
export class PrismaModule {}
