import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  JOB_NAMES,
  TASK_MILESTONE_QUEUE,
  type TaskMilestoneRunPayload,
} from '../queue/queue.constants';

@Injectable()
export class TaskTrackingQueueService {
  private readonly log = new Logger(TaskTrackingQueueService.name);

  constructor(
    @Inject(TASK_MILESTONE_QUEUE)
    private readonly taskMilestoneQueue: Queue<TaskMilestoneRunPayload>,
  ) {}

  async enqueueMilestoneRun(triggerMode: 'manual' | 'cron' | 'queue') {
    const payload: TaskMilestoneRunPayload = { triggerMode };
    const job = await this.taskMilestoneQueue.add(JOB_NAMES.TASK_MILESTONE_RUN, payload);
    this.log.log(
      `[queue:${this.taskMilestoneQueue.name}] enqueued jobId=${job.id ?? '-'} name=${job.name} triggerMode=${payload.triggerMode}`,
    );
    return {
      ok: true,
      queued: true,
      queueName: this.taskMilestoneQueue.name,
      jobId: String(job.id ?? ''),
      jobName: job.name,
      triggerMode: payload.triggerMode,
    };
  }
}
