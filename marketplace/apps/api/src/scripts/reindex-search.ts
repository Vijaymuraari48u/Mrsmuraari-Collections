import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { SearchService } from '../modules/search/search.service';

/** Rebuilds the OpenSearch product index from MySQL (no-op message when OpenSearch is not configured). */
async function main() {
  process.env.JOBS_MODE = 'producer';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });
  try {
    const r = await app.get(SearchService).reindexAll();
    if (r.engine === 'mysql') console.log('OPENSEARCH_URL is not set: search reads MySQL directly, so there is no index to rebuild.');
    else console.log(`Indexed ${r.indexed} live products; removed ${r.removed} non-live products from the index.`);
  } finally {
    await app.close();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
