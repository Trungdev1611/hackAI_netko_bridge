import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsChannelService } from '../teams-channel/teams-channel.service';

export type BridgeProjectDto = {
  id: string;
  name: string;
  tenantId: string;
  teamId: string;
  channelId: string;
  sharingUrl: string;
  githubRepo: string | null;
  gitlabProjectPath: string | null;
  reportRootMessageId: string | null;
  lastSuccessfulDeploySha: string | null;
  dailyReportEnabled: boolean;
};

@Injectable()
export class BridgeProjectService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly teams: TeamsChannelService,
  ) {}

  private defaultTenantId(): string {
    return this.config.get<string>('GRAPH_TENANT_ID')?.trim() ?? '';
  }

  private normalizeGithubRepo(raw?: string): string | null {
    const v = raw?.trim();
    if (!v) return null;
    if (/^[^/\s]+\/[^/\s]+$/.test(v)) return v.toLowerCase();
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      throw new BadRequestException('GitHub repo phải là owner/repo hoặc link hợp lệ.');
    }
    if (!u.hostname.toLowerCase().includes('github.com')) {
      throw new BadRequestException('Link GitHub không hợp lệ.');
    }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new BadRequestException('Link GitHub cần có dạng github.com/org/repo');
    }
    return `${parts[0]}/${parts[1]}`.toLowerCase();
  }

  private normalizeGitlabProjectPath(raw?: string): string | null {
    const v = raw?.trim();
    if (!v) return null;
    if (/^\d+$/.test(v)) return v;
    if (/^[^/\s]+\/[^/\s]+$/.test(v)) return v;
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      throw new BadRequestException('GitLab project phải là project id/path hoặc link hợp lệ.');
    }
    if (!u.hostname.toLowerCase().includes('gitlab')) {
      throw new BadRequestException('Link GitLab không hợp lệ.');
    }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new BadRequestException('Link GitLab cần có dạng gitlab.com/group/project');
    }
    return parts.join('/');
  }

  private toDto(row: {
    id: string;
    name: string;
    tenantId: string;
    teamId: string;
    channelId: string;
    sharingUrl: string;
    githubRepo: string | null;
    gitlabProjectPath: string | null;
    reportRootMessageId: string | null;
    lastSuccessfulDeploySha: string | null;
    dailyReportEnabled: boolean;
  }): BridgeProjectDto {
    return {
      id: row.id,
      name: row.name,
      tenantId: row.tenantId,
      teamId: row.teamId,
      channelId: row.channelId,
      sharingUrl: row.sharingUrl,
      githubRepo: row.githubRepo,
      gitlabProjectPath: row.gitlabProjectPath,
      reportRootMessageId: row.reportRootMessageId,
      lastSuccessfulDeploySha: row.lastSuccessfulDeploySha,
      dailyReportEnabled: row.dailyReportEnabled,
    };
  }

  async list(): Promise<BridgeProjectDto[]> {
    const rows = await this.prisma.bridgeProject.findMany({
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((r) => this.toDto(r));
  }

  async findByGithubRepo(githubRepo: string) {
    return this.prisma.bridgeProject.findFirst({
      where: { githubRepo: githubRepo.trim().toLowerCase() || undefined },
    });
  }

  private async createOrRefreshReportRoot(params: {
    id: string;
    name: string;
    teamId: string;
    channelId: string;
  }) {
    const sent = await this.teams.sendChannelMessage({
      teamId: params.teamId,
      channelId: params.channelId,
      html: `<p>📌 <strong>Báo cáo dự án: ${escapeHtml(params.name)}</strong></p><p>Thread này dùng dài hạn để nhận thông báo deploy thành công, nhận báo cáo vào lúc 17h hàng ngày theo lịch.
      </br> </p>`,
    });
    return this.prisma.bridgeProject.update({
      where: { id: params.id },
      data: { reportRootMessageId: sent.messageId },
    });
  }

  async initializeReportThread(id: string): Promise<BridgeProjectDto> {
    const project = await this.prisma.bridgeProject.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const row = await this.createOrRefreshReportRoot({
      id: project.id,
      name: project.name,
      teamId: project.teamId,
      channelId: project.channelId,
    });
    return this.toDto(row);
  }

  async backfillMissingReportThreads(): Promise<{
    created: number;
    failed: { id: string; name: string; error: string }[];
  }> {
    const projects = await this.prisma.bridgeProject.findMany({
      where: { reportRootMessageId: null },
      orderBy: { updatedAt: 'desc' },
    });
    let created = 0;
    const failed: { id: string; name: string; error: string }[] = [];

    for (const p of projects) {
      try {
        await this.createOrRefreshReportRoot({
          id: p.id,
          name: p.name,
          teamId: p.teamId,
          channelId: p.channelId,
        });
        created++;
      } catch (e: unknown) {
        failed.push({
          id: p.id,
          name: p.name,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }

    return { created, failed };
  }

  async create(body: {
    name?: string;
    teamId?: string;
    channelId?: string;
    sharingUrl?: string;
    tenantId?: string;
    githubRepo?: string;
    gitlabProjectPath?: string;
    dailyReportEnabled?: boolean;
  }): Promise<BridgeProjectDto> {
    const name = body.name?.trim() ?? '';
    const teamId = body.teamId?.trim() ?? '';
    const channelId = body.channelId?.trim() ?? '';
    if (!name) throw new BadRequestException('Tên dự án không được để trống.');
    if (!teamId || !channelId) {
      throw new BadRequestException('teamId và channelId là bắt buộc.');
    }
    const tenantId = body.tenantId?.trim() || this.defaultTenantId();
    if (!tenantId) {
      throw new BadRequestException(
        'Thiếu tenantId — cấu hình GRAPH_TENANT_ID hoặc gửi tenantId.',
      );
    }
    const githubRepo = this.normalizeGithubRepo(body.githubRepo);
    const gitlabProjectPath = this.normalizeGitlabProjectPath(body.gitlabProjectPath);

    let row;
    try {
      row = await this.prisma.bridgeProject.create({
        data: {
          name,
          tenantId,
          teamId,
          channelId,
          sharingUrl: body.sharingUrl?.trim() ?? '',
          githubRepo,
          gitlabProjectPath,
          dailyReportEnabled: Boolean(body.dailyReportEnabled),
        },
      });
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new BadRequestException('Project bị trùng team/channel hoặc repo đã được dùng.');
      }
      throw e;
    }

    try {
      row = await this.createOrRefreshReportRoot({
        id: row.id,
        name,
        teamId,
        channelId,
      });
    } catch {
      // Không fail create project nếu gửi post root chưa thành công.
    }

    return this.toDto(row);
  }

  async update(
    id: string,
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
  ): Promise<BridgeProjectDto> {
    const existing = await this.prisma.bridgeProject.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy dự án.');
    const name = body.name?.trim();
    const teamId = body.teamId?.trim();
    const channelId = body.channelId?.trim();
    if (name !== undefined && !name) {
      throw new BadRequestException('Tên dự án không được để trống.');
    }
    if (teamId !== undefined && !teamId) {
      throw new BadRequestException('teamId không được để trống.');
    }
    if (channelId !== undefined && !channelId) {
      throw new BadRequestException('channelId không được để trống.');
    }
    const tenantNext =
      body.tenantId !== undefined
        ? body.tenantId.trim() || this.defaultTenantId()
        : undefined;
    if (tenantNext !== undefined && !tenantNext) {
      throw new BadRequestException('tenantId không hợp lệ.');
    }
    const githubRepo = body.githubRepo !== undefined
      ? this.normalizeGithubRepo(body.githubRepo)
      : undefined;
    const gitlabProjectPath = body.gitlabProjectPath !== undefined
      ? this.normalizeGitlabProjectPath(body.gitlabProjectPath)
      : undefined;
    const reportRootMessageId = body.reportRootMessageId !== undefined
      ? body.reportRootMessageId.trim() || null
      : undefined;
    const dailyReportEnabled = body.dailyReportEnabled;

    try {
      const row = await this.prisma.bridgeProject.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(teamId !== undefined ? { teamId } : {}),
          ...(channelId !== undefined ? { channelId } : {}),
          ...(body.sharingUrl !== undefined
            ? { sharingUrl: body.sharingUrl.trim() }
            : {}),
          ...(tenantNext !== undefined ? { tenantId: tenantNext } : {}),
          ...(githubRepo !== undefined ? { githubRepo } : {}),
          ...(gitlabProjectPath !== undefined ? { gitlabProjectPath } : {}),
          ...(reportRootMessageId !== undefined
            ? { reportRootMessageId }
            : {}),
          ...(dailyReportEnabled !== undefined ? { dailyReportEnabled } : {}),
        },
      });
      return this.toDto(row);
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new BadRequestException('Project bị trùng team/channel hoặc repo đã được dùng.');
      }
      throw e;
    }
  }

  async remove(id: string): Promise<{ ok: true }> {
    const existing = await this.prisma.bridgeProject.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy dự án.');
    await this.prisma.bridgeProject.delete({ where: { id } });
    return { ok: true };
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
