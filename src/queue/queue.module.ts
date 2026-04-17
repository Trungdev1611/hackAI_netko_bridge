import { Global, Module, type OnModuleDestroy, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { Queue } from 'bullmq';
import {
  BULLMQ_CONNECTION,
  DAILY_SUMMARY_QUEUE,
  QUEUE_NAMES,
  TASK_MILESTONE_QUEUE,
} from './queue.constants';
import { QueueSchedulerService } from './queue.scheduler.service';

// Small helpers to keep config parsing consistent.
function asInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.floor(n);
}

function asBool(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const v = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

@Injectable()
class QueueResourcesCleanup implements OnModuleDestroy {
  constructor(
    @Inject(DAILY_SUMMARY_QUEUE)
    private readonly dailySummaryQueue: Queue,
    @Inject(TASK_MILESTONE_QUEUE)
    private readonly taskMilestoneQueue: Queue,
    @Inject(BULLMQ_CONNECTION)
    private readonly redis: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    // Ensure we close queues and Redis connections gracefully (important for worker processes).
    await Promise.allSettled([
      this.dailySummaryQueue.close(),
      this.taskMilestoneQueue.close(),
      this.redis.quit(),
    ]);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: BULLMQ_CONNECTION,
      useFactory: (config: ConfigService) => {
        // Connection configuration supports either a full REDIS_URL or discrete host/port/db.
        // This keeps local dev (docker-compose) and managed Redis (single URL) consistent.
        const url = config.get<string>('REDIS_URL')?.trim();
        const host = config.get<string>('REDIS_HOST')?.trim() || '127.0.0.1';
        const port = asInt(config.get<string>('REDIS_PORT'), 6379);
        const db = asInt(config.get<string>('REDIS_DB'), 0);
        const username = config.get<string>('REDIS_USERNAME')?.trim() || undefined;
        const password = config.get<string>('REDIS_PASSWORD')?.trim() || undefined;
        const tlsEnabled = asBool(config.get<string>('REDIS_TLS_ENABLED'), false);
        const connectTimeout = asInt(config.get<string>('REDIS_CONNECT_TIMEOUT_MS'), 10_000);

        return url
          ? new Redis(url, {
              // BullMQ recommends disabling per-request retry limit to avoid stalled queues.
              // (A reconnect is handled at the connection level instead.)
              maxRetriesPerRequest: null,
              connectTimeout,
            })
          : new Redis({
              host,
              port,
              db,
              username,
              password,
              tls: tlsEnabled ? {} : undefined,
              // See note above.
              maxRetriesPerRequest: null,
              connectTimeout,
            });
      },
      inject: [ConfigService],
    },
    {
      provide: DAILY_SUMMARY_QUEUE,
      useFactory: (redis: Redis, config: ConfigService) =>
        new Queue(QUEUE_NAMES.DAILY_SUMMARY, {
          connection: redis,
          defaultJobOptions: {
            // Default policy; can be overridden per-job when we start enqueueing (phase 2+).
            attempts: asInt(config.get<string>('BULLMQ_DEFAULT_ATTEMPTS'), 3),
            removeOnComplete: asInt(
              config.get<string>('BULLMQ_REMOVE_ON_COMPLETE_COUNT'),
              200,
            ),
            removeOnFail: asInt(config.get<string>('BULLMQ_REMOVE_ON_FAIL_COUNT'), 500),
            backoff: {
              type: 'exponential',
              delay: asInt(config.get<string>('BULLMQ_BACKOFF_DELAY_MS'), 5_000),
            },
          },
        }),
      inject: [BULLMQ_CONNECTION, ConfigService],
    },
    {
      provide: TASK_MILESTONE_QUEUE,
      useFactory: (redis: Redis, config: ConfigService) =>
        new Queue(QUEUE_NAMES.TASK_MILESTONE, {
          connection: redis,
          defaultJobOptions: {
            // Same defaults as daily-summary; tuned later if needed.
            attempts: asInt(config.get<string>('BULLMQ_DEFAULT_ATTEMPTS'), 3),
            removeOnComplete: asInt(
              config.get<string>('BULLMQ_REMOVE_ON_COMPLETE_COUNT'),
              200,
            ),
            removeOnFail: asInt(config.get<string>('BULLMQ_REMOVE_ON_FAIL_COUNT'), 500),
            backoff: {
              type: 'exponential',
              delay: asInt(config.get<string>('BULLMQ_BACKOFF_DELAY_MS'), 5_000),
            },
          },
        }),
      inject: [BULLMQ_CONNECTION, ConfigService],
    },
    QueueResourcesCleanup,
    QueueSchedulerService,
  ],
  exports: [BULLMQ_CONNECTION, DAILY_SUMMARY_QUEUE, TASK_MILESTONE_QUEUE],
})
export class QueueModule {}
