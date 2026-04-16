import { Controller, Get, Query } from '@nestjs/common';
import { OpsService } from './ops.service';

@Controller('ops')
export class OpsController {
  constructor(private readonly ops: OpsService) {}

  @Get('jobs/queue-preview')
  queuePreview() {
    return this.ops.getJobsQueuePreview();
  }

  @Get('daily-summary/history')
  dailySummaryHistory(
    @Query('projectId') projectId: string | undefined,
    @Query('days') days: string | undefined,
  ) {
    return this.ops.getDailySummaryHistory({
      projectId: (projectId ?? '').trim(),
      days: days ? Number(days) : 7,
    });
  }
}
