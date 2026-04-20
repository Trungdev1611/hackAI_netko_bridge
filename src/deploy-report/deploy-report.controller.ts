import { Body, Controller, Headers, Logger, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DeployReportService } from './deploy-report.service';
import { DeployReportSchedulerService } from './deploy-report.scheduler';

@Controller('deploy-report')
export class DeployReportController {
  private readonly log = new Logger(DeployReportController.name);
  constructor(private readonly svc: DeployReportService, private readonly deployReportScheduler: DeployReportSchedulerService) {}

  @Post('github-webhook')
  async githubWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-github-event') githubEvent: string | undefined,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Headers('x-github-delivery') deliveryId: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    this.log.log(
      `incoming GitHub webhook delivery=${(deliveryId ?? '').trim() || 'n/a'} event=${(githubEvent ?? '').trim() || '-'} contentType=${req.headers['content-type'] ?? '-'}`,
    );
    return this.svc.handleGithubWebhook({
      event: (githubEvent ?? '').trim(),
      signature: (signature ?? '').trim(),
      deliveryId: (deliveryId ?? '').trim(),
      payload: body,
      rawBody: req.rawBody,
    });
  }

  @Post('projects/:id/daily-summary/run-now')
  async runDailySummaryNow(@Param('id') id: string) {
    return this.deployReportScheduler.dailySummaryQueueRunImmediately(id);
  }
}
