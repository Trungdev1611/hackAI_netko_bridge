import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { BridgeProjectService } from './bridge-project.service';

@Controller('bridge-projects')
export class BridgeProjectController {
  constructor(private readonly svc: BridgeProjectService) {}

  @Get()
  list() {
    return this.svc.list();
  }

  @Post()
  create(
    @Body()
    body: {
      name?: string;
      teamId?: string;
      channelId?: string;
      sharingUrl?: string;
      tenantId?: string;
      githubRepo?: string;
      gitlabProjectPath?: string;
      dailyReportEnabled?: boolean;
    },
  ) {
    return this.svc.create(body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      teamId?: string;
      channelId?: string;
      sharingUrl?: string;
      tenantId?: string;
      githubRepo?: string;
      gitlabProjectPath?: string;
      reportRootMessageId?: string;
      dailyReportEnabled?: boolean;
    },
  ) {
    return this.svc.update(id, body);
  }


  @Post(':id/init-report-thread')
  initReportThread(@Param('id') id: string) {
    return this.svc.initializeReportThread(id);
  }

  @Post('backfill-report-threads')
  backfillReportThreads() {
    return this.svc.backfillMissingReportThreads();
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.svc.remove(id);
  }
}
