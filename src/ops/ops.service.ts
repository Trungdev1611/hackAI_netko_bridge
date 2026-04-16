import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

type QueuePreviewItem = {
  jobType: 'daily-summary' | 'task-milestone';
  scopeId: string;
  scopeName: string;
  status: 'scheduled';
  nextRunAt: string;
  etaSeconds: number;
  schedule: string;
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
    private readonly config: ConfigService,
  ) {}

  async getJobsQueuePreview(): Promise<{
    now: string;
    items: QueuePreviewItem[];
  }> {
    const now = new Date();
    const dailyNext = this.next17hInHoChiMinh(now);
    const milestoneExpr =
      this.config.get<string>('TASK_MILESTONE_CRON')?.trim() || '*/15 * * * * *';
    const milestoneNext = this.nextFromSimpleCron(now, milestoneExpr);

    const [projects, tracks] = await Promise.all([
      this.prisma.bridgeProject.findMany({
        where: { dailyReportEnabled: true },
        select: { id: true, name: true },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.taskTracking.findMany({
        where: { isFinalResolved: false },
        select: { screenName: true },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const items: QueuePreviewItem[] = [
      ...projects.map((p) => ({
        jobType: 'daily-summary' as const,
        scopeId: p.id,
        scopeName: p.name,
        status: 'scheduled' as const,
        nextRunAt: dailyNext.toISOString(),
        etaSeconds: Math.max(0, Math.floor((dailyNext.getTime() - now.getTime()) / 1000)),
        schedule: this.humanizeSchedule('0 0 17 * * *', 'Asia/Ho_Chi_Minh'),
      })),
      ...tracks.map((t) => ({
        jobType: 'task-milestone' as const,
        scopeId: t.screenName,
        scopeName: t.screenName,
        status: 'scheduled' as const,
        nextRunAt: milestoneNext.toISOString(),
        etaSeconds: Math.max(0, Math.floor((milestoneNext.getTime() - now.getTime()) / 1000)),
        schedule: this.humanizeSchedule(milestoneExpr),
      })),
    ].sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));

    return { now: now.toISOString(), items };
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

  private next17hInHoChiMinh(now: Date): Date {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const h = get('hour');
    const targetUtc = Date.UTC(y, m - 1, d, 10, 0, 0); // 17:00 ICT = 10:00 UTC
    if (h < 17) return new Date(targetUtc);
    return new Date(targetUtc + 24 * 60 * 60 * 1000);
  }

  private nextFromSimpleCron(now: Date, expr: string): Date {
    const everySeconds = expr.match(/^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*\s+\*$/);
    if (everySeconds) {
      const n = Math.max(1, Number(everySeconds[1]));
      const cur = Math.floor(now.getTime() / 1000);
      const next = Math.floor(cur / n) * n + n;
      return new Date(next * 1000);
    }
    const everyMinutes = expr.match(/^0\s+\*\/(\d+)\s+\*\s+\*\s+\*\s+\*$/);
    if (everyMinutes) {
      const n = Math.max(1, Number(everyMinutes[1]));
      const curMs = now.getTime();
      const curMin = Math.floor(curMs / 60000);
      const nextMin = Math.floor(curMin / n) * n + n;
      return new Date(nextMin * 60000);
    }
    return new Date(now.getTime() + 60_000);
  }

  private humanizeSchedule(expr: string, tz?: string): string {
    const everySeconds = expr.match(/^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*\s+\*$/);
    if (everySeconds) {
      const n = Number(everySeconds[1]);
      return `Every ${n} second${n > 1 ? 's' : ''} (${expr})`;
    }
    const everyMinutes = expr.match(/^0\s+\*\/(\d+)\s+\*\s+\*\s+\*\s+\*$/);
    if (everyMinutes) {
      const n = Number(everyMinutes[1]);
      return `Every ${n} minute${n > 1 ? 's' : ''} (${expr})`;
    }
    const dailyAtHour = expr.match(/^0\s+0\s+(\d{1,2})\s+\*\s+\*\s+\*$/);
    if (dailyAtHour) {
      const hh = dailyAtHour[1].padStart(2, '0');
      const zone = tz ? ` ${tz}` : '';
      return `Daily at ${hh}:00${zone} (${expr})`;
    }
    return `Custom (${expr})`;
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
