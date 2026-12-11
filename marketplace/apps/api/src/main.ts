import 'dotenv/config';
import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import * as path from 'path';
import { AppModule } from './app.module';
import { assertProductionConfig, env } from './config/env';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { isPrivateMediaPath } from './common/infra/storage.service';

(BigInt.prototype as any).toJSON = function toJSON() { return this.toString(); };

async function bootstrap(): Promise<void> {
  assertProductionConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, bufferLogs: false });
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cookieParser());
  app.enableCors({ origin: env.corsOrigins, credentials: true });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: false }));
  app.useGlobalFilters(new AllExceptionsFilter());
  // Private uploads (KYC documents, payment screenshots, import files, database backups) live outside the public storage folder
  // (STORAGE_PRIVATE_DIR) and are opened only through audited admin endpoints. This check is a second layer against URL tricks.
  app.use('/media', (req: { path: string }, res: { status(c: number): { end(): void } }, next: () => void) => (isPrivateMediaPath(req.path) ? res.status(404).end() : next()));
  app.useStaticAssets(path.resolve(env.storageDir), { prefix: '/media', maxAge: '30d', dotfiles: 'deny' });
  app.setGlobalPrefix('api', { exclude: ['media/{*path}', 'health', 'sitemap.xml', 'google-feed.xml', 'pinterest-rss.xml'] });
  app.enableShutdownHooks();
  await app.listen(env.port, env.host);
  new Logger('Bootstrap').log(`API listening on ${env.host}:${env.port}, public URL ${env.apiUrl} (env=${env.nodeEnv})`);
}

void bootstrap();
