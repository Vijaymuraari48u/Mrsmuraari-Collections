import { Global, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../config/env';

export type JobHandler = (data: any) => Promise<unknown>;

/**
 * Background jobs on BullMQ (Redis). When REDIS_URL is not configured (local
 * development) jobs run in-process right after the request, so every feature
 * still works without Redis. Each job name is idempotent by design: handlers
 * must tolerate being retried.
 */
@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly log = new Logger('Jobs');
  private readonly handlers = new Map<string, JobHandler>();
  private connection: IORedis | null = null;
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor() {
    if (env.redisUrl) {
      this.connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
      this.queue = new Queue('mm-default', { connection: this.connection });
    }
  }

  register(name: string, handler: JobHandler): void {
    this.handlers.set(name, handler);
    // JOBS_MODE=producer: this process only enqueues (run `npm run start:worker` separately).
    if (this.connection && !this.worker && process.env.JOBS_MODE !== 'producer') {
      this.worker = new Worker('mm-default', (job: Job) => this.run(job.name, job.data), {
        connection: this.connection, concurrency: 5,
      });
      this.worker.on('failed', (job, err) => this.log.error(`job ${job?.name}#${job?.id} failed: ${err.message}`));
    }
  }

  async enqueue(name: string, data: unknown, opts: { jobId?: string; delayMs?: number; attempts?: number } = {}): Promise<void> {
    if (this.queue) {
      await this.queue.add(name, data, {
        jobId: opts.jobId, delay: opts.delayMs, attempts: opts.attempts ?? 5,
        backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: 1000, removeOnFail: 5000,
      });
      return;
    }
    setTimeout(() => {
      this.run(name, data).catch((e) => this.log.error(`inline job ${name} failed: ${(e as Error).message}`));
    }, opts.delayMs ?? 0);
  }

  /** Repeatable (cron-like) job; in inline mode a simple interval is used. */
  async repeat(name: string, everyMs: number, data: unknown = {}): Promise<void> {
    if (this.queue) {
      await this.queue.add(name, data, { repeat: { every: everyMs }, jobId: `repeat:${name}` });
      return;
    }
    setInterval(() => void this.run(name, data).catch((e) => this.log.error(`${name}: ${(e as Error).message}`)), everyMs).unref();
  }

  private async run(name: string, data: unknown): Promise<unknown> {
    const h = this.handlers.get(name);
    if (!h) throw new Error(`No handler registered for job "${name}"`);
    return h(data);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    this.connection?.disconnect();
  }
}

@Global()
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
