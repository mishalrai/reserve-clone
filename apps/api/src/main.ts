import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './config/env';

/** For local runs: pick up apps/api/.env when there is one. Deployed environments set real variables. */
function loadDotEnv(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    // No .env file: the environment is expected to be set already.
  }
}

async function bootstrap(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const app = await NestFactory.create(AppModule, { bodyParser: true, bufferLogs: true });
  configureApp(app);

  // API documentation is a development aid only; it is not served on staging or production.
  if (env.NODE_ENV === 'development') {
    const config = new DocumentBuilder().setTitle('Sawari API').setVersion('1').addBearerAuth().build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  }

  await app.listen(env.PORT, '0.0.0.0');
  new Logger('Bootstrap').log(`API listening on :${env.PORT} (${env.NODE_ENV})`);
}

void bootstrap();
