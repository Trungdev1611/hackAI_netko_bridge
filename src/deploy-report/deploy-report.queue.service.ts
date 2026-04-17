import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  DAILY_SUMMARY_QUEUE,
  JOB_NAMES,
  type DailySummaryRunProjectPayload,
} from '../queue/queue.constants';

@Injectable()
export class DeployReportQueueService {
  private readonly log = new Logger(DeployReportQueueService.name);

  constructor(
    @Inject(DAILY_SUMMARY_QUEUE)
    private readonly dailySummaryQueue: Queue<DailySummaryRunProjectPayload>,
  ) {}

  async enqueueDailySummaryProject(projectId: string, triggerMode: 'manual' | 'cron' | 'queue') {
    const payload: DailySummaryRunProjectPayload = {
      projectId: projectId.trim(),
      triggerMode,
    };
    const job = await this.dailySummaryQueue.add(JOB_NAMES.DAILY_SUMMARY_RUN_PROJECT, payload);
    this.log.log(
      `[queue:${this.dailySummaryQueue.name}] enqueued jobId=${job.id ?? '-'} name=${job.name} projectId=${payload.projectId} triggerMode=${payload.triggerMode}`,
    );
    return {
      ok: true,
      queued: true,
      queueName: this.dailySummaryQueue.name,
      jobId: String(job.id ?? ''),
      jobName: job.name,
      projectId: payload.projectId,
      triggerMode: payload.triggerMode,
    };
  }
}
