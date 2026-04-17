import { Injectable } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import {
  DAILY_SUMMARY_QUEUE,
  TASK_MILESTONE_QUEUE,
  type DailySummaryRunProjectPayload,
  type TaskMilestoneRunPayload,
} from '../queue/queue.constants';

type QueuePreviewItem = {
  jobType: 'daily-summary' | 'task-milestone';
  queueName: string;
  jobId: string;
  jobName: string;
  scopeId: string | null;
  scopeName: string;
  status: 'waiting' | 'active' | 'delayed' | 'failed' | 'completed';
  nextRunAt: string | null;
  etaSeconds: number | null;
  attemptsMade: number;
  attemptsMax: number | null;
  schedule: string | null;
  failedReason: string | null;
};

type DailySummaryCounts = {
  pending: number;
  inprogress: number;
  testing: number;
  closed: number;
};

@Injectable()
export class OpsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DAILY_SUMMARY_QUEUE)
    private readonly dailySummaryQueue: Queue<DailySummaryRunProjectPayload>,
    @Inject(TASK_MILESTONE_QUEUE)
    private readonly taskMilestoneQueue: Queue<TaskMilestoneRunPayload>,
  ) {}

  async getJobsQueuePreview(): Promise<{
    now: string;
    counts: {
      dailySummary: Record<string, number>;
      taskMilestone: Record<string, number>;
    };
    items: QueuePreviewItem[];
  }> {
    const now = new Date();
    const [dailyJobs, taskJobs, dailyCounts, taskCounts, projectMap] = await Promise.all([
      this.dailySummaryQueue.getJobs(['waiting', 'active', 'delayed', 'failed', 'completed'], 0, 100),
      this.taskMilestoneQueue.getJobs(['waiting', 'active', 'delayed', 'failed', 'completed'], 0, 100),
      this.dailySummaryQueue.getJobCounts(
        'waiting',
        'active',
        'delayed',
        'failed',
        'completed',
      ),
      this.taskMilestoneQueue.getJobCounts(
        'waiting',
        'active',
        'delayed',
        'failed',
        'completed',
      ),
      this.prisma.bridgeProject.findMany({
        select: { id: true, name: true },
      }),
    ]);
    const byProjectId = new Map(projectMap.map((x) => [x.id, x.name]));

    const dailyItems = dailyJobs.map((job) =>
      this.mapJobPreviewItem({
        now,
        job,
        jobType: 'daily-summary',
        queueName: this.dailySummaryQueue.name,
        resolveScopeName: (scopeId) => byProjectId.get(scopeId) ?? scopeId,
      }),
    );
    const taskItems = taskJobs.map((job) =>
      this.mapJobPreviewItem({
        now,
        job,
        jobType: 'task-milestone',
        queueName: this.taskMilestoneQueue.name,
        resolveScopeName: (scopeId) => scopeId,
      }),
    );
    const repeatItems = await this.getRepeatableScheduleItems(now);

    const items = [...dailyItems, ...taskItems, ...repeatItems].sort((a, b) => {
      const aTs = a.nextRunAt ? Date.parse(a.nextRunAt) : Number.MAX_SAFE_INTEGER;
      const bTs = b.nextRunAt ? Date.parse(b.nextRunAt) : Number.MAX_SAFE_INTEGER;
      return aTs - bTs;
    });

    return {
      now: now.toISOString(),
      counts: {
        dailySummary: dailyCounts,
        taskMilestone: taskCounts,
      },
      items,
    };
  }

  async getDailySummaryHistory(params: { projectId: string; days?: number }) {
    const projectId = params.projectId.trim();
    const days = Math.min(Math.max(params.days ?? 7, 1), 30);
    const rows = await this.prisma.dailySummaryReportLog.findMany({
      where: { projectId },
      orderBy: { reportDate: 'desc' },
      take: days,
      select: { reportDate: true, payload: true },
    });
    console.log('DailySummaryReportLog rows', rows, days);
    const items = rows
      .map((r) => {
        const payload = (r.payload ?? {}) as { todayCounts?: Partial<DailySummaryCounts> };
        const counts = this.normalizeCounts(payload.todayCounts);
        const total = counts.pending + counts.inprogress + counts.testing + counts.closed;
        return {
          date: r.reportDate,
          counts,
          total,
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      projectId,
      days,
      latestDate: items.length ? items[items.length - 1].date : null,
      items,
    };
  }

  private mapJobPreviewItem(params: {
    now: Date;
    job: Job;
    jobType: QueuePreviewItem['jobType'];
    queueName: string;
    resolveScopeName: (scopeId: string) => string;
  }): QueuePreviewItem {
    const state = params.job.finishedOn
      ? 'completed'
      : params.job.failedReason
        ? 'failed'
        : params.job.processedOn
          ? 'active'
          : params.job.delay && params.job.delay > 0
            ? 'delayed'
            : 'waiting';
    const scopeId = this.extractScopeId(params.job);
    const nextRunAt = this.resolveNextRunAt(params.job);
    const etaSeconds = nextRunAt
      ? Math.max(0, Math.floor((Date.parse(nextRunAt) - params.now.getTime()) / 1000))
      : null;
    return {
      jobType: params.jobType,
      queueName: params.queueName,
      jobId: String(params.job.id ?? ''),
      jobName: params.job.name,
      scopeId,
      scopeName: scopeId ? params.resolveScopeName(scopeId) : '-',
      status: state,
      nextRunAt,
      etaSeconds,
      attemptsMade: params.job.attemptsMade ?? 0,
      attemptsMax:
        typeof params.job.opts.attempts === 'number' ? params.job.opts.attempts : null,
      schedule: null,
      failedReason: params.job.failedReason ?? null,
    };
  }

  private extractScopeId(job: Job): string | null {
    const data = (job.data ?? {}) as { projectId?: string };
    const projectId = data.projectId?.trim();
    if (projectId) return projectId;
    return null;
  }

  private resolveNextRunAt(job: Job): string | null {
    if (job.finishedOn) return null;
    if (job.processedOn) return null;
    if (job.delay && job.delay > 0 && job.timestamp) {
      return new Date(job.timestamp + job.delay).toISOString();
    }
    if (job.timestamp) return new Date(job.timestamp).toISOString();
    return null;
  }

  private async getRepeatableScheduleItems(now: Date): Promise<QueuePreviewItem[]> {
    const out: QueuePreviewItem[] = [];
    const queueSpecs: Array<{
      queue: Queue;
      jobType: QueuePreviewItem['jobType'];
    }> = [
      { queue: this.dailySummaryQueue, jobType: 'daily-summary' },
      { queue: this.taskMilestoneQueue, jobType: 'task-milestone' },
    ];
    for (const spec of queueSpecs) {
      try {
        const rows = await spec.queue.getRepeatableJobs(0, 10, true);
        for (const row of rows) {
          const nextRunAt = row.next ? new Date(row.next).toISOString() : null;
          out.push({
            jobType: spec.jobType,
            queueName: spec.queue.name,
            jobId: row.key,
            jobName: row.name,
            scopeId: null,
            scopeName: 'repeat-schedule',
            status: 'delayed',
            nextRunAt,
            etaSeconds: nextRunAt
              ? Math.max(0, Math.floor((Date.parse(nextRunAt) - now.getTime()) / 1000))
              : null,
            attemptsMade: 0,
            attemptsMax: null,
            schedule: row.pattern ?? null,
            failedReason: null,
          });
        }
      } catch {
        // Some BullMQ versions can fail on repeat introspection; jobs still run normally.
      }
    }
    return out;
  }

  private normalizeCounts(input?: Partial<DailySummaryCounts>): DailySummaryCounts {
    return {
      pending: this.toNonNegativeInt(input?.pending),
      inprogress: this.toNonNegativeInt(input?.inprogress),
      testing: this.toNonNegativeInt(input?.testing),
      closed: this.toNonNegativeInt(input?.closed),
    };
  }

  private toNonNegativeInt(v: unknown): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.floor(n));
  }
}
