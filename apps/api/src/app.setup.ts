import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

/** Everything that shapes HTTP behaviour, shared by the real server and the integration tests. */
export function configureApp(app: INestApplication): void {
  const express = app as NestExpressApplication;
  // Every Nest and application log line goes through the structured logger (JSON; see common/logging.ts).
  app.useLogger(app.get(Logger));
  // One reverse proxy (the web app or a load balancer) sits in front; trust exactly one hop for client IPs.
  express.set('trust proxy', 1);
  express.disable('x-powered-by');
  app.setGlobalPrefix('api/v1');
  app.use(
    helmet({
      // The API serves JSON and private files only; nothing here should ever be framed or run scripts.
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.enableShutdownHooks();
}
