import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type Job } from 'bullmq';
import type Redis from 'ioredis';
import {
  BULLMQ_CONNECTION,
  JOB_NAMES,
  QUEUE_NAMES,
  type TaskMilestoneRunPayload,
} from '../queue/queue.constants';
import { TaskTrackingService } from './task-tracking.service';

@Injectable()
export class TaskTrackingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(TaskTrackingWorker.name);
  private worker: Worker<TaskMilestoneRunPayload> | null = null;

  constructor(
    @Inject(BULLMQ_CONNECTION)
    private readonly redis: Redis,
    private readonly config: ConfigService,
    private readonly taskTracking: TaskTrackingService,
  ) {}

  onModuleInit(): void {
    if ((this.config.get<string>('APP_PROCESS_ROLE') ?? 'api') !== 'worker') return;
    const concurrency = Number(
      this.config.get<string>('BULLMQ_TASK_MILESTONE_WORKER_CONCURRENCY') ?? 1,
    );
    this.worker = new Worker<TaskMilestoneRunPayload>(
      QUEUE_NAMES.TASK_MILESTONE,
      async (job) => this.processJob(job),
      {
        connection: this.redis,
        concurrency: Number.isFinite(concurrency) && concurrency > 0 ? Math.floor(concurrency) : 1,
      },
    );
    this.worker.on('failed', (job, err) => {
      this.log.error(
        `[queue:${QUEUE_NAMES.TASK_MILESTONE}] failed jobId=${job?.id ?? '-'} name=${job?.name ?? '-'} attempt=${job?.attemptsMade ?? 0} error=${err.message}`,
      );
    });
    this.worker.on('completed', (job) => {
      this.log.log(
        `[queue:${QUEUE_NAMES.TASK_MILESTONE}] completed jobId=${job.id ?? '-'} name=${job.name} attempt=${job.attemptsMade}`,
      );
    });
    this.log.log(
      `[queue:${QUEUE_NAMES.TASK_MILESTONE}] worker started concurrency=${this.worker.opts.concurrency ?? 1}`,
    );
  }

  private async processJob(job: Job<TaskMilestoneRunPayload>) {
    this.log.log(
      `[queue:${QUEUE_NAMES.TASK_MILESTONE}] processing jobId=${job.id ?? '-'} name=${job.name} attempt=${job.attemptsMade + 1}`,
    );
    if (job.name !== JOB_NAMES.TASK_MILESTONE_RUN) {
      throw new Error(`Unsupported task-milestone job: ${job.name}`);
    }
    return this.taskTracking.runMilestoneRunner('queue');
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.worker) return;
    await this.worker.close();
    this.worker = null;
  }
}
