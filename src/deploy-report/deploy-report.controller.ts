import { Body, Controller, Headers, Logger, Param, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { DeployReportQueueService } from './deploy-report.queue.service';
import { DeployReportService } from './deploy-report.service';

@Controller('deploy-report')
export class DeployReportController {
  private readonly log = new Logger(DeployReportController.name);
  constructor(
    private readonly svc: DeployReportService,
    private readonly queue: DeployReportQueueService,
    private readonly config: ConfigService,
  ) {}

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
    const useQueue = (this.config.get<string>('BULLMQ_MANUAL_TRIGGERS_USE_QUEUE') ?? 'true')
      .trim()
      .toLowerCase();
    if (['0', 'false', 'no', 'off'].includes(useQueue)) {
      return this.svc.runDailySummaryNow(id);
    }
    return this.queue.enqueueDailySummaryProject(id, 'manual');
  }
}
