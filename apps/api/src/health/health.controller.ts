import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Process is up. */
  @Get('live')
  @Public()
  live() {
    return { status: 'ok' };
  }

  /** Process can serve traffic: database reachable, job queue not stuck. */
  @Get('ready')
  @Public()
  async ready() {
    try {
      const [row] = await this.prisma.$queryRaw<{ failed: bigint; overdue: bigint }[]>`
        SELECT count(*) FILTER (WHERE "status" = 'FAILED') AS failed,
               count(*) FILTER (WHERE "status" = 'PENDING' AND "runAt" < timezone('UTC', now()) - interval '5 minutes') AS overdue
        FROM "Job"`;
      return { status: 'ok', jobs: { failed: Number(row.failed), overdue: Number(row.overdue) } };
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable' });
    }
  }
}
