import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import { AdminModule } from './admin/admin.module';
import { ManageModule } from './admin/manage.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BookingsModule } from './bookings/bookings.module';
import { AuthGuard } from './common/auth.guard';
import { AllExceptionsFilter } from './common/errors.filter';
import { LOG_STREAM, loggerParams } from './common/logging';
import { ENV, Env } from './config/env';
import { ContentModule } from './content/content.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { SearchModule } from './search/search.module';
import { SettingsModule } from './settings/settings.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    PrismaModule,
    LoggerModule.forRootAsync({
      inject: [ENV, LOG_STREAM],
      useFactory: (env: Env, stream: DestinationStream | null) => loggerParams(env, stream ?? undefined),
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // Read at request time so the integration suite can switch limits on for its own test.
      skipIf: () => process.env.RATE_LIMIT_DISABLED === 'true' && process.env.NODE_ENV !== 'production',
    }),
    AuditModule,
    SettingsModule,
    JobsModule,
    NotificationsModule,
    AuthModule,
    SearchModule,
    BookingsModule,
    PaymentsModule,
    UsersModule,
    AdminModule,
    ManageModule,
    ContentModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
