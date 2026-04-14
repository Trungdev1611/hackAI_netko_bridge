import { Body, Controller, Headers, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DeployReportService } from './deploy-report.service';

@Controller('deploy-report')
export class DeployReportController {
  constructor(private readonly svc: DeployReportService) {}

  @Post('github-webhook')
  async githubWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-github-event') githubEvent: string | undefined,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.svc.handleGithubWebhook({
      event: (githubEvent ?? '').trim(),
      signature: (signature ?? '').trim(),
      payload: body,
      rawBody: req.rawBody,
    });
  }
}
