import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import {
  DAILY_SUMMARY_QUEUE,
  JOB_NAMES,
  TASK_MILESTONE_QUEUE,
  type DailySummaryRunProjectPayload,
  type TaskMilestoneRunPayload,
} from './queue.constants';

function asBool(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const v = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

@Injectable()
export class QueueSchedulerService implements OnModuleInit {
  private readonly log = new Logger(QueueSchedulerService.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(DAILY_SUMMARY_QUEUE)
    private readonly dailySummaryQueue: Queue<DailySummaryRunProjectPayload>,
    @Inject(TASK_MILESTONE_QUEUE)
    private readonly taskMilestoneQueue: Queue<TaskMilestoneRunPayload>,
  ) {}

  async onModuleInit(): Promise<void> {
    const role = (this.config.get<string>('APP_PROCESS_ROLE') ?? 'api').trim().toLowerCase();
    const schedulerEnabled = asBool(
      this.config.get<string>('BULLMQ_SCHEDULER_ENABLED'),
      false,
    );
    if (role !== 'api' || !schedulerEnabled) return;

    // Repeatable jobs are created on startup and are idempotent by `jobId`.
    await this.dailySummaryQueue.add(
      JOB_NAMES.DAILY_SUMMARY_RUN_ALL,
      { projectId: '', triggerMode: 'cron' },
      {
        jobId: 'repeat.daily-summary.run-all',
        repeat: {
          pattern: '0 0 17 * * *',
          tz: 'Asia/Ho_Chi_Minh',
        },
      },
    );

    const milestonePattern =
      this.config.get<string>('TASK_MILESTONE_CRON')?.trim() || '*/15 * * * * *';
    await this.taskMilestoneQueue.add(
      JOB_NAMES.TASK_MILESTONE_RUN,
      { triggerMode: 'cron' },
      {
        jobId: 'repeat.task-milestone.run',
        repeat: {
          pattern: milestonePattern,
        },
      },
    );

    this.log.log(
      `BullMQ repeatable jobs registered (daily=0 0 17 * * *, milestone=${milestonePattern})`,
    );
  }
}
