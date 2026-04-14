import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { BridgeProjectService } from '../bridge-project/bridge-project.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsChannelService } from '../teams-channel/teams-channel.service';

type GitHubWorkflowRunPayload = {
  action?: string;
  repository?: { full_name?: string };
  workflow_run?: {
    conclusion?: string;
    html_url?: string;
    head_branch?: string;
    head_sha?: string;
    head_commit?: { message?: string };
    name?: string;
  };
};

type GitlabIssue = {
  iid: number;
  title: string;
  web_url: string;
  assignees?: { name?: string; username?: string }[];
};

@Injectable()
export class DeployReportService {
  private readonly log = new Logger(DeployReportService.name);
  private readonly issueRe = /(?:^|\s)issue-(\d+)\//gi;

  constructor(
    private readonly config: ConfigService,
    private readonly bridgeProjects: BridgeProjectService,
    private readonly teams: TeamsChannelService,
    private readonly prisma: PrismaService,
  ) {}

  async handleGithubWebhook(params: {
    event: string;
    signature: string;
    payload: Record<string, unknown>;
    rawBody?: Buffer;
  }) {
    if (!this.isValidSignature(params.signature, params.rawBody)) {
      return { ok: false, ignored: true, reason: 'invalid signature' };
    }
    if (params.event !== 'workflow_run') {
      return { ok: true, ignored: true, reason: 'event not handled' };
    }

    const payload = params.payload as GitHubWorkflowRunPayload;
    if (
      payload.action !== 'completed' ||
      payload.workflow_run?.conclusion !== 'success'
    ) {
      return { ok: true, ignored: true, reason: 'workflow not successful' };
    }

    const repo = (payload.repository?.full_name ?? '').trim().toLowerCase();
    if (!repo) {
      return { ok: true, ignored: true, reason: 'missing repository full_name' };
    }

    const project = await this.bridgeProjects.findByGithubRepo(repo);
    if (!project) {
      return { ok: true, ignored: true, reason: 'project not mapped by github repo' };
    }
    if (!project.reportRootMessageId) {
      return { ok: true, ignored: true, reason: 'project missing root report message id' };
    }

    const commitMessages = [payload.workflow_run?.head_commit?.message ?? ''].filter(Boolean);
    const parsed = this.parseIssueIids(commitMessages);
    const issueIids = [...parsed.validIids];
    const issues: GitlabIssue[] = [];
    const missingIids: number[] = [];

    for (const iid of issueIids) {
      const issue = await this.fetchGitlabIssue(project.gitlabProjectPath ?? '', iid);
      if (issue) issues.push(issue);
      else missingIids.push(iid);
    }

    const mentionEmails = await this.collectMentionEmailsFromIssues(issues);
    const html = this.buildDeployReplyHtml({
      projectName: project.name,
      repo,
      workflowName: payload.workflow_run?.name ?? 'Deploy workflow',
      workflowUrl: payload.workflow_run?.html_url ?? '',
      headBranch: payload.workflow_run?.head_branch ?? '',
      headSha: payload.workflow_run?.head_sha ?? '',
      issues,
      invalidMessages: parsed.invalidMessages,
      missingIids,
    });

    await this.teams.sendReplyToMessage({
      teamId: project.teamId,
      channelId: project.channelId,
      rootMessageId: project.reportRootMessageId,
      mentionEmails,
      html,
    });

    return {
      ok: true,
      projectId: project.id,
      sent: true,
      parsedIssueCount: issues.length,
      invalidCommitCount: parsed.invalidMessages.length,
      missingIidCount: missingIids.length,
    };
  }

  private isValidSignature(signature: string, rawBody?: Buffer): boolean {
    const secret = this.config.get<string>('GITHUB_WEBHOOK_SECRET')?.trim();
    if (!secret) return true;
    if (!signature || !rawBody) return false;
    const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    const got = Buffer.from(signature);
    const exp = Buffer.from(expected);
    if (got.length !== exp.length) return false;
    return timingSafeEqual(got, exp);
  }

  private parseIssueIids(commitMessages: string[]): {
    validIids: Set<number>;
    invalidMessages: string[];
  } {
    const validIids = new Set<number>();
    const invalidMessages: string[] = [];

    for (const msg of commitMessages) {
      const m = msg.trim();
      if (!m) continue;
      let hasMatch = false;
      this.issueRe.lastIndex = 0;
      for (const found of m.matchAll(this.issueRe)) {
        const iid = Number(found[1]);
        if (Number.isInteger(iid) && iid > 0) {
          validIids.add(iid);
          hasMatch = true;
        }
      }
      if (!hasMatch) invalidMessages.push(m);
    }
    return { validIids, invalidMessages };
  }

  private async fetchGitlabIssue(projectPath: string, iid: number): Promise<GitlabIssue | null> {
    const project = projectPath.trim();
    if (!project) return null;
    const token = this.config.get<string>('GITLAB_TOKEN')?.trim();
    if (!token) {
      this.log.warn('Thiếu GITLAB_TOKEN nên bỏ qua tra cứu issue GitLab');
      return null;
    }
    const base = this.config.get<string>('GITLAB_BASE_URL')?.trim() || 'https://gitlab.com';
    const timeoutMs = Number(this.config.get<string>('GITLAB_TIMEOUT_MS') ?? '10000');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${base.replace(/\/$/, '')}/api/v4/projects/${encodeURIComponent(project)}/issues/${iid}`;
      const res = await fetch(url, {
        headers: { 'PRIVATE-TOKEN': token },
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        this.log.warn(`GitLab issue lookup failed (${res.status}) for ${project}#${iid}`);
        return null;
      }
      return (await res.json()) as GitlabIssue;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async collectMentionEmailsFromIssues(issues: GitlabIssue[]): Promise<string[]> {
    const names = [...new Set(issues.flatMap((i) => i.assignees ?? []).map((a) => (a.name ?? a.username ?? '').trim()).filter(Boolean))];
    const emails: string[] = [];
    const seen = new Set<string>();

    for (const name of names) {
      const map = await this.prisma.userMapping.findFirst({
        where: { nickname: { equals: name, mode: 'insensitive' } },
        select: { email: true },
      });
      if (!map?.email) continue;
      const key = map.email.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      emails.push(map.email.trim());
    }
    return emails;
  }

  private buildDeployReplyHtml(params: {
    projectName: string;
    repo: string;
    workflowName: string;
    workflowUrl: string;
    headBranch: string;
    headSha: string;
    issues: GitlabIssue[];
    invalidMessages: string[];
    missingIids: number[];
  }): string {
    const shortSha = params.headSha ? params.headSha.slice(0, 8) : '-';
    const issueLines = params.issues.length
      ? `<ul>${params.issues.map((i) => `<li><a href="${escapeHtml(i.web_url)}">#${i.iid}</a> - ${escapeHtml(i.title)}</li>`).join('')}</ul>`
      : '<p>Không tìm thấy ticket hợp lệ từ commit vừa deploy.</p>';

    const invalid = params.invalidMessages.length
      ? `<p>⚠️ Có commit chưa đúng format <code>issue-<iid>/...</code>: ${escapeHtml(params.invalidMessages.join(' | '))}</p>`
      : '';

    const missing = params.missingIids.length
      ? `<p>⚠️ Không tìm thấy issue GitLab cho IID: ${params.missingIids.join(', ')}</p>`
      : '';

    const workflowLink = params.workflowUrl
      ? `<a href="${escapeHtml(params.workflowUrl)}">${escapeHtml(params.workflowName)}</a>`
      : escapeHtml(params.workflowName);

    return `<p>✅ Deploy thành công cho dự án <strong>${escapeHtml(params.projectName)}</strong> (${escapeHtml(params.repo)}).</p><p>Workflow: ${workflowLink}<br/>Branch: <strong>${escapeHtml(params.headBranch || '-')}</strong> • SHA: <code>${escapeHtml(shortSha)}</code></p>${issueLines}${missing}${invalid}`;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
