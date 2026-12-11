import 'dotenv/config';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { assertProductionConfig, env } from './config/env';

/**
 * Background worker: same modules as the API but no HTTP server. Every
 * service registers its job handlers on startup, so this process consumes
 * the BullMQ queue (emails, search indexing, imports, supplier sync,
 * shipment tracking, wallet release...). Run the API with JOBS_MODE=producer
 * when a dedicated worker is deployed.
 */
async function bootstrap() {
  assertProductionConfig();
  if (!env.redisUrl) throw new Error('The worker needs REDIS_URL. Without Redis, jobs run inside the API process.');
  process.env.JOBS_MODE = 'worker';
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: false });
  app.enableShutdownHooks();
  new Logger('Worker').log('Worker started; consuming queue mm-default');
}

bootstrap().catch((e) => { console.error(e); process.exit(1); });
