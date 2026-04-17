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
  type DailySummaryRunProjectPayload,
} from '../queue/queue.constants';
import { DeployReportService } from './deploy-report.service';

@Injectable()
export class DeployReportWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(DeployReportWorker.name);
  private worker: Worker<DailySummaryRunProjectPayload> | null = null;

  constructor(
    @Inject(BULLMQ_CONNECTION)
    private readonly redis: Redis,
    private readonly config: ConfigService,
    private readonly deployReport: DeployReportService,
  ) {}

  onModuleInit(): void {
    if ((this.config.get<string>('APP_PROCESS_ROLE') ?? 'api') !== 'worker') return;
    const concurrency = Number(this.config.get<string>('BULLMQ_DAILY_WORKER_CONCURRENCY') ?? 2);
    this.worker = new Worker<DailySummaryRunProjectPayload>(
      QUEUE_NAMES.DAILY_SUMMARY,
      async (job) => this.processJob(job),
      {
        connection: this.redis,
        concurrency: Number.isFinite(concurrency) && concurrency > 0 ? Math.floor(concurrency) : 2,
      },
    );
    this.worker.on('failed', (job, err) => {
      this.log.error(
        `[queue:${QUEUE_NAMES.DAILY_SUMMARY}] failed jobId=${job?.id ?? '-'} name=${job?.name ?? '-'} attempt=${job?.attemptsMade ?? 0} error=${err.message}`,
      );
    });
    this.worker.on('completed', (job) => {
      this.log.log(
        `[queue:${QUEUE_NAMES.DAILY_SUMMARY}] completed jobId=${job.id ?? '-'} name=${job.name} attempt=${job.attemptsMade}`,
      );
    });
    this.log.log(
      `[queue:${QUEUE_NAMES.DAILY_SUMMARY}] worker started concurrency=${this.worker.opts.concurrency ?? 1}`,
    );
  }

  private async processJob(job: Job<DailySummaryRunProjectPayload>) {
    this.log.log(
      `[queue:${QUEUE_NAMES.DAILY_SUMMARY}] processing jobId=${job.id ?? '-'} name=${job.name} attempt=${job.attemptsMade + 1}`,
    );
    if (job.name === JOB_NAMES.DAILY_SUMMARY_RUN_ALL) {
      return this.deployReport.runDailySummaryAllRunner('queue');
    }
    if (job.name !== JOB_NAMES.DAILY_SUMMARY_RUN_PROJECT) {
      throw new Error(`Unsupported daily-summary job: ${job.name}`);
    }
    const projectId = job.data.projectId?.trim();
    if (!projectId) throw new Error('Missing projectId in job payload');
    return this.deployReport.runDailySummaryRunner(projectId, 'queue');
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.worker) return;
    await this.worker.close();
    this.worker = null;
  }
}
