import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// import { Cron } from '@nestjs/schedule'; //cái này để chạy cron job - chuyển sang bullmq nên không cần cron nữa
import { createHmac, timingSafeEqual } from 'crypto';
import { mkdir, appendFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import { BridgeProjectService } from '../bridge-project/bridge-project.service';
import { PrismaService } from '../prisma/prisma.service';
import { InlineMentionInput } from '../teams-channel/teams-channel.service';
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
    actor?: { login?: string };
  };
};

type GitHubCompareResponse = {
  commits?: { commit?: { message?: string } }[];
};

type GitlabIssue = {
  iid: number;
  title: string;
  web_url: string;
  assignees?: { name?: string; username?: string }[];
};

type IssueLineMention = {
  token: string;
  email: string;
  fallbackText: string;
};

type GitlabIssueListItem = {
  state?: string;
  labels?: string[];
};

type DailyTicketCounts = {
  pending: number;
  inprogress: number;
  testing: number;
  closed: number;
};

@Injectable()
export class DeployReportService {
  private readonly log = new Logger(DeployReportService.name);
  private readonly issueRe = /(?:^|\s)issue-(\d+)\//gi;
  private fileLogInit: Promise<string | undefined> | null = null;
  private lastLoggedDeliveryId: string | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly bridgeProjects: BridgeProjectService,
    private readonly teams: TeamsChannelService,
    private readonly prisma: PrismaService,
  ) {}

  // @Cron('0 0 17 * * *', { timeZone: 'Asia/Ho_Chi_Minh' }) //chuyển sang bullmq nên không cần cron nữa 
  async runDailySummaryCron(): Promise<void> {
    const trace = '[daily-summary][cron]';
    await this.logWithFile('log', `${trace} started`);
    const projects = await this.prisma.bridgeProject.findMany({
      where: { dailyReportEnabled: true },
      orderBy: { updatedAt: 'desc' },
    });
    await this.logWithFile('log', `${trace} projects=${projects.length}`);
    for (const p of projects) {
      try {
        await this.runDailySummaryForProject(p.id, 'cron');
      } catch (e: unknown) {
        await this.logWithFile(
          'error',
          `${trace} projectId=${p.id} failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    await this.logWithFile('log', `${trace} completed`);
  }



  async runDailySummaryNow(projectId: string) {
    return this.runDailySummaryForProject(projectId, 'manual');
  }

  async handleGithubWebhook(params: {
    event: string;
    signature: string;
    deliveryId?: string;
    payload: Record<string, unknown>;
    rawBody?: Buffer;
  }) {
    const trace = `[delivery:${params.deliveryId || 'n/a'}]`;
    await this.logWithFile(
      'log',
      `${trace} webhook received event=${params.event || '-'} rawBodyBytes=${params.rawBody?.length ?? 0}`,
    );
    if (!this.isValidSignature(params.signature, params.rawBody)) {
      await this.logWithFile('warn', `${trace} ignored: invalid signature`);
      return { ok: false, ignored: true, reason: 'invalid signature' };
    }
    if (params.event !== 'workflow_run') {
      await this.logWithFile(
        'log',
        `${trace} ignored: event not handled (${params.event || '-'})`,
      );
      return { ok: true, ignored: true, reason: 'event not handled' };
    }

    const payload = params.payload as GitHubWorkflowRunPayload;
    const action = payload.action ?? '';
    const conclusion = payload.workflow_run?.conclusion ?? '';
    await this.logWithFile(
      'log',
      `${trace} workflow payload action=${action || '-'} conclusion=${conclusion || '-'}`,
    );
    if (action !== 'completed') {
      await this.logWithFile(
        'warn',
        `${trace} ignored: workflow not completed (action=${action || '-'})`,
      );
      return { ok: true, ignored: true, reason: 'workflow not completed' };
    }

    const repo = (payload.repository?.full_name ?? '').trim().toLowerCase();
    if (!repo) {
      await this.logWithFile('warn', `${trace} ignored: missing repository full_name`);
      return { ok: true, ignored: true, reason: 'missing repository full_name' };
    }
    await this.logWithFile('log', `${trace} repository resolved repo=${repo}`);

    const project = await this.bridgeProjects.findByGithubRepo(repo);
    if (!project) {
      await this.logWithFile(
        'warn',
        `${trace} ignored: project not mapped for repo=${repo}`,
      );
      return { ok: true, ignored: true, reason: 'project not mapped by github repo' };
    }
    if (!project.reportRootMessageId) {
      await this.logWithFile(
        'warn',
        `${trace} ignored: project missing root report message id (projectId=${project.id})`,
      );
      return { ok: true, ignored: true, reason: 'project missing root report message id' };
    }
    await this.logWithFile(
      'log',
      `${trace} project mapped projectId=${project.id} gitlabProjectPath=${project.gitlabProjectPath ?? '-'} rootMessageId=${project.reportRootMessageId} lastSuccessfulDeploySha=${project.lastSuccessfulDeploySha ?? '-'}`,
    );

    const commitMessages = await this.collectCommitMessagesFromSuccessfulRange({
      projectId: project.id,
      lastSuccessfulDeploySha: project.lastSuccessfulDeploySha ?? '',
      repo,
      headSha: payload.workflow_run?.head_sha ?? '',
      headCommitMessage: payload.workflow_run?.head_commit?.message ?? '',
      trace,
    });
    const parsed = this.parseIssueIids(commitMessages);
    const issueIids = [...parsed.validIids];
    await this.logWithFile(
      'log',
      `${trace} parsed commits validIids=${issueIids.join(',') || '-'} invalidCount=${parsed.invalidMessages.length}`,
    );

    let parsedIssueCount = issueIids.length;
    let missingIidCount = 0;

    if (conclusion === 'success') {
      const issues: GitlabIssue[] = [];
      const missingIids: number[] = [];
      for (const iid of issueIids) {
        await this.logWithFile('log', `${trace} gitlab lookup start iid=${iid}`);
        const issue = await this.fetchGitlabIssue(project.gitlabProjectPath ?? '', iid);
        if (issue) {
          issues.push(issue);
          await this.logWithFile(
            'log',
            `${trace} gitlab lookup success iid=${iid} title="${issue.title}"`,
          );
        } else {
          missingIids.push(iid);
          await this.logWithFile('warn', `${trace} gitlab lookup missing/failed iid=${iid}`);
        }
      }

      const inlineMentionsByIssue = await this.collectInlineMentionsByIssue(issues);
      const mentionEmails = [
        ...new Set(
          Object.values(inlineMentionsByIssue)
            .flat()
            .map((m) => m.email.trim())
            .filter(Boolean),
        ),
      ];
      await this.logWithFile(
        'log',
        `${trace} mention emails resolved count=${mentionEmails.length} values=${mentionEmails.join(',') || '-'}`,
      );
      const html = this.buildDeployReplyHtml({
        projectName: project.name,
        repo,
        gitlabProjectPath: project.gitlabProjectPath ?? '',
        headBranch: payload.workflow_run?.head_branch ?? '',
        headSha: payload.workflow_run?.head_sha ?? '',
        issues,
        issueIids,
        inlineMentionsByIssue,
        invalidMessages: parsed.invalidMessages,
        missingIids,
      });

      await this.logWithFile(
        'log',
        `${trace} sending Teams success reply teamId=${project.teamId} channelId=${project.channelId}`,
      );
      await this.teams.sendReplyToMessage({
        teamId: project.teamId,
        channelId: project.channelId,
        rootMessageId: project.reportRootMessageId,
        mentionEmails: [],
        inlineMentions: Object.values(inlineMentionsByIssue).flat(),
        html,
      });
      await this.logWithFile('log', `${trace} Teams success reply sent successfully`);
      parsedIssueCount = issues.length;
      missingIidCount = missingIids.length;
      const deployedSha = (payload.workflow_run?.head_sha ?? '').trim();
      if (deployedSha) {
        await this.prisma.bridgeProject.update({
          where: { id: project.id },
          data: { lastSuccessfulDeploySha: deployedSha },
        });
        await this.logWithFile(
          'log',
          `${trace} updated lastSuccessfulDeploySha=${deployedSha}`,
        );
      }
    } else {
      const committerLogin = (payload.workflow_run?.actor?.login ?? '').trim();
      const committerEmail = await this.resolveCommitterEmailByGithubLogin(
        committerLogin,
      );
      const failureMentions = issueIids.map((iid, idx) => ({
        token: `[[FAIL_COMMITTER:${iid}:${idx}]]`,
        email: committerEmail ?? '',
        fallbackText: committerLogin || 'người commit',
      }));
      const inlineMentions: InlineMentionInput[] = committerEmail
        ? failureMentions.map((m) => ({
            token: m.token,
            email: m.email,
            fallbackText: m.fallbackText,
          }))
        : [];
      const html = this.buildDeployFailureReplyHtml({
        projectName: project.name,
        repo,
        gitlabProjectPath: project.gitlabProjectPath ?? '',
        headBranch: payload.workflow_run?.head_branch ?? '',
        headSha: payload.workflow_run?.head_sha ?? '',
        issueIids,
        invalidMessages: parsed.invalidMessages,
        conclusion,
        committerLogin: committerLogin || 'unknown',
        allowMentionToken: Boolean(committerEmail),
      });
      await this.logWithFile(
        'log',
        `${trace} sending Teams failure reply teamId=${project.teamId} channelId=${project.channelId} committer=${committerLogin || '-'} mappedEmail=${committerEmail || '-'}`,
      );
      await this.teams.sendReplyToMessage({
        teamId: project.teamId,
        channelId: project.channelId,
        rootMessageId: project.reportRootMessageId,
        mentionEmails: [],
        inlineMentions,
        html,
      });
      await this.logWithFile('log', `${trace} Teams failure reply sent successfully`);
    }

    return {
      ok: true,
      projectId: project.id,
      sent: true,
      conclusion,
      parsedIssueCount: issueIids.length,
      invalidCommitCount: parsed.invalidMessages.length,
      missingIidCount,
    };
  }

  private isValidSignature(signature: string, rawBody?: Buffer): boolean {
    const secret = this.config.get<string>('GITHUB_WEBHOOK_SECRET')?.trim() || 'Trungdev1611';
    if (!secret) return true;
    if (!signature || !rawBody) return false;
    const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    const got = Buffer.from(signature);
    const exp = Buffer.from(expected);
    if (got.length !== exp.length) return false;
    return timingSafeEqual(got, exp);
  }

  private getFileLogPath(): string {
    const fromEnv = this.config.get<string>('DEPLOY_REPORT_LOG_FILE')?.trim();
    if (fromEnv) return resolve(fromEnv);
    return resolve(process.cwd(), 'logs', 'deploy-report.log');
  }

  private async ensureFileLogReady(): Promise<void> {
    if (!this.fileLogInit) {
      const filePath = this.getFileLogPath();
      this.fileLogInit = mkdir(dirname(filePath), { recursive: true });
    }
    await this.fileLogInit;
  }

  private async appendToLogFile(level: 'log' | 'warn' | 'error', message: string): Promise<void> {
    try {
      await this.ensureFileLogReady();
      const deliveryMatch = message.match(/\[delivery:([^\]]+)\]/);
      const deliveryId = deliveryMatch?.[1] ?? 'n/a';
      if (this.lastLoggedDeliveryId !== deliveryId) {
        this.lastLoggedDeliveryId = deliveryId;
        const marker =
          `\n${'-'.repeat(72)}\n` +
          `${new Date().toISOString()} [DELIVERY] ${deliveryId}\n` +
          `${'-'.repeat(72)}\n`;
        await appendFile(this.getFileLogPath(), marker, 'utf8');
      }
      const row = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}\n`;
      await appendFile(this.getFileLogPath(), row, 'utf8');
    } catch (e: unknown) {
      this.log.error(
        `failed writing deploy-report file log: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  private async logWithFile(level: 'log' | 'warn' | 'error', message: string): Promise<void> {
    if (level === 'warn') this.log.warn(message);
    else if (level === 'error') this.log.error(message);
    else this.log.log(message);
    await this.appendToLogFile(level, message);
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

  private async collectCommitMessagesFromSuccessfulRange(params: {
    projectId: string;
    lastSuccessfulDeploySha: string;
    repo: string;
    headSha: string;
    headCommitMessage: string;
    trace: string;
  }): Promise<string[]> {
    const fallback = [params.headCommitMessage].filter(Boolean);
    const from = params.lastSuccessfulDeploySha.trim();
    const to = params.headSha.trim();
    if (!to) {
      await this.logWithFile(
        'warn',
        `${params.trace} missing head_sha, fallback to head_commit message`,
      );
      return fallback;
    }
    if (!from) {
      await this.logWithFile(
        'log',
        `${params.trace} first successful deploy for projectId=${params.projectId}, fallback to head_commit message`,
      );
      return fallback;
    }
    if (from === to) {
      await this.logWithFile(
        'log',
        `${params.trace} head_sha unchanged (${to}), fallback to head_commit message`,
      );
      return fallback;
    }
    const compared = await this.fetchCommitMessagesFromGitHubCompare(
      params.repo,
      from,
      to,
      params.trace,
    );
    if (!compared.length) {
      await this.logWithFile(
        'warn',
        `${params.trace} compare commits empty for ${from}...${to}, fallback to head_commit message`,
      );
      return fallback;
    }
    await this.logWithFile(
      'log',
      `${params.trace} compare commits resolved count=${compared.length} from=${from.slice(0, 8)} to=${to.slice(0, 8)}`,
    );
    return compared;
  }

  private async fetchCommitMessagesFromGitHubCompare(
    repo: string,
    fromSha: string,
    toSha: string,
    trace: string,
  ): Promise<string[]> {
    const [owner, name] = repo.split('/');
    if (!owner || !name) return [];
    const base =
      this.config.get<string>('GITHUB_API_BASE_URL')?.trim() ||
      'https://api.github.com';
    const token =
      this.config.get<string>('GITHUB_TOKEN')?.trim() ||
      this.config.get<string>('GH_TOKEN')?.trim() ||
      '';
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'netko-bridge',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const timeoutMs = Number(
      this.config.get<string>('GITHUB_COMPARE_TIMEOUT_MS') ?? '10000',
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${base.replace(
        /\/$/,
        '',
      )}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        name,
      )}/compare/${encodeURIComponent(fromSha)}...${encodeURIComponent(toSha)}`;
      const res = await fetch(url, {
        headers,
        signal: controller.signal,
      });
      if (!res.ok) {
        await this.logWithFile(
          'warn',
          `${trace} github compare failed (${res.status}) for ${repo} ${fromSha.slice(0, 8)}...${toSha.slice(0, 8)}`,
        );
        return [];
      }
      const json = (await res.json()) as GitHubCompareResponse;
      return (json.commits ?? [])
        .map((c) => c.commit?.message?.trim() ?? '')
        .filter(Boolean);
    } catch (e: unknown) {
      await this.logWithFile(
        'warn',
        `${trace} github compare error for ${repo}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchGitlabIssue(projectPath: string, iid: number): Promise<GitlabIssue | null> {
    const project = this.normalizeGitlabProjectPath(projectPath);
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

  private normalizeGitlabProjectPath(raw?: string): string {
    const v = (raw ?? '').trim();
    if (!v) return '';
    if (/^\d+$/.test(v)) return v;
    if (/^[^/\s]+\/[^/\s]+$/.test(v)) return v;
    try {
      const u = new URL(v);
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
    } catch {
      return '';
    }
    return '';
  }

  private buildGitlabIssueUrl(projectPath: string, iid: number): string {
    const project = this.normalizeGitlabProjectPath(projectPath);
    if (!project || !Number.isInteger(iid) || iid <= 0) return '';
    const base = this.config.get<string>('GITLAB_BASE_URL')?.trim() || 'https://gitlab.com';
    if (/^\d+$/.test(project)) {
      return `${base.replace(/\/$/, '')}/-/project/${project}/issues/${iid}`;
    }
    return `${base.replace(/\/$/, '')}/${project}/-/issues/${iid}`;
  }

  private async collectInlineMentionsByIssue(
    issues: GitlabIssue[],
  ): Promise<Record<number, IssueLineMention[]>> {
    const out: Record<number, IssueLineMention[]> = {};
    for (const issue of issues) {
      const assignees = issue.assignees ?? [];
      const items: IssueLineMention[] = [];
      for (let idx = 0; idx < assignees.length; idx++) {
        const a = assignees[idx];
        const nickname = (a.name ?? a.username ?? '').trim();
        if (!nickname) continue;
        const map = await this.prisma.userMapping.findFirst({
          where: { nickname: { equals: nickname, mode: 'insensitive' } },
          select: { email: true },
        });
        if (!map?.email?.trim()) continue;
        items.push({
          token: `[[ISSUE_MENTION:${issue.iid}:${idx}]]`,
          email: map.email.trim(),
          fallbackText: nickname,
        });
      }
      out[issue.iid] = items;
    }
    return out;
  }

  private async resolveCommitterEmailByGithubLogin(
    login: string,
  ): Promise<string | null> {
    const v = login.trim();
    if (!v) return null;
    const map = await this.prisma.userMapping.findFirst({
      where: { nickname: { equals: v, mode: 'insensitive' } },
      select: { email: true },
    });
    return map?.email?.trim() || null;
  }

  private getReportDateInVietnam(d = new Date()): string {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(d);
  }

  private getPrevDateString(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  }

  private emptyDailyCounts(): DailyTicketCounts {
    return { pending: 0, inprogress: 0, testing: 0, closed: 0 };
  }

  private normalizeStatusLabel(v: string): keyof DailyTicketCounts | null {
    const x = v.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!x) return null;
    if (x === 'pending' || x === 'todo' || x === 'open') return 'pending';
    if (x === 'inprogress' || x === 'doing' || x === 'progress') return 'inprogress';
    if (x === 'testing' || x === 'qa' || x === 'uat') return 'testing';
    if (x === 'closed' || x === 'done' || x === 'resolved') return 'closed';
    return null;
  }

  private resolveIssueDailyStatus(issue: GitlabIssueListItem): keyof DailyTicketCounts {
    if ((issue.state ?? '').trim().toLowerCase() === 'closed') return 'closed';
    const normalized = new Set(
      (issue.labels ?? [])
        .map((lb) => this.normalizeStatusLabel(lb))
        .filter((v): v is keyof DailyTicketCounts => Boolean(v)),
    );
    if (normalized.has('testing')) return 'testing';
    if (normalized.has('inprogress')) return 'inprogress';
    if (normalized.has('pending')) return 'pending';
    return 'pending';
  }

  private async fetchGitlabDailyCounts(projectPath: string): Promise<DailyTicketCounts> {
    const project = this.normalizeGitlabProjectPath(projectPath);
    if (!project) return this.emptyDailyCounts();
    const token = this.config.get<string>('GITLAB_TOKEN')?.trim();
    if (!token) return this.emptyDailyCounts();
    const base = this.config.get<string>('GITLAB_BASE_URL')?.trim() || 'https://gitlab.com';
    const perPage = 100;
    const out = this.emptyDailyCounts();
    for (let page = 1; page <= 10; page++) {
      const url =
        `${base.replace(/\/$/, '')}/api/v4/projects/${encodeURIComponent(project)}/issues` +
        `?state=all&per_page=${perPage}&page=${page}`;
      const res = await fetch(url, { headers: { 'PRIVATE-TOKEN': token } });
      if (!res.ok) break;
      const rows = (await res.json()) as GitlabIssueListItem[];
      if (!Array.isArray(rows) || !rows.length) break;
      for (const issue of rows) out[this.resolveIssueDailyStatus(issue)] += 1;
      if (rows.length < perPage) break;
    }
    return out;
  }

  private buildDailySummaryHtml(params: {
    projectName: string;
    repo: string;
    today: string;
    yesterdayCounts: DailyTicketCounts;
    todayCounts: DailyTicketCounts;
  }): string {
    const rows: (keyof DailyTicketCounts)[] = ['pending', 'inprogress', 'testing', 'closed'];
    const labelMap: Record<keyof DailyTicketCounts, string> = {
      pending: 'Pending',
      inprogress: 'In Progress',
      testing: 'Testing',
      closed: 'Closed',
    };
    const labelStyleMap: Record<keyof DailyTicketCounts, string> = {
      pending:
        'display:inline-block;padding:2px 8px;border-radius:999px;background:#475569;color:#ffffff;font-weight:700;',
      inprogress:
        'display:inline-block;padding:2px 8px;border-radius:999px;background:#b91c1c;color:#ffffff;font-weight:700;',
      testing:
        'display:inline-block;padding:2px 8px;border-radius:999px;background:#d97706;color:#ffffff;font-weight:700;',
      closed:
        'display:inline-block;padding:2px 8px;border-radius:999px;background:#15803d;color:#ffffff;font-weight:700;',
    };
    const tr = rows
      .map((k) => {
        const y = params.yesterdayCounts[k] ?? 0;
        const t = params.todayCounts[k] ?? 0;
        const diff = t - y;
        const sign = diff > 0 ? `+${diff}` : `${diff}`;
        const diffColor = diff > 0 ? '#b91c1c' : diff < 0 ? '#15803d' : '#334155';
        return (
          '<tr>' +
          `<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;"><span style="${labelStyleMap[k]}">${labelMap[k]}</span></td>` +
          `<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:600;">${y}</td>` +
          `<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:600;">${t}</td>` +
          `<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:700;color:${diffColor};">${sign}</td>` +
          '</tr>'
        );
      })
      .join('');
    const yTotal = rows.reduce((s, k) => s + (params.yesterdayCounts[k] ?? 0), 0);
    const tTotal = rows.reduce((s, k) => s + (params.todayCounts[k] ?? 0), 0);
    const totalDiff = tTotal - yTotal;
    const totalSign = totalDiff > 0 ? `+${totalDiff}` : `${totalDiff}`;
    const totalDiffColor =
      totalDiff > 0 ? '#b91c1c' : totalDiff < 0 ? '#15803d' : '#334155';
    return [
      '<div style="font-family:Segoe UI,Tahoma,sans-serif;color:#0f172a;">',
      `<p style="margin:0 0 10px;font-size:15px;line-height:1.4;">📊 <strong>Daily Summary</strong> · <strong>${escapeHtml(params.projectName)}</strong>`,
      `<br/><span style="font-size:13px;color:#475569;">Repo: ${escapeHtml(params.repo || '-')} · Ngày ${escapeHtml(params.today)}</span></p>`,
      '<div style="border:1px solid #dbe2ea;border-radius:10px;overflow:hidden;background:#ffffff;">',
      '<table style="width:100%;border-collapse:collapse;font-size:13px;">',
      '<thead>',
      '<tr style="background:#f8fafc;color:#334155;">',
      '<th style="padding:10px 12px;text-align:left;border-bottom:1px solid #e5e7eb;">Ticket Type</th>',
      '<th style="padding:10px 12px;text-align:center;border-bottom:1px solid #e5e7eb;">Yesterday</th>',
      '<th style="padding:10px 12px;text-align:center;border-bottom:1px solid #e5e7eb;">Today</th>',
      '<th style="padding:10px 12px;text-align:center;border-bottom:1px solid #e5e7eb;">Delta</th>',
      '</tr>',
      '</thead>',
      '<tbody>',
      tr,
      '<tr style="background:#f8fafc;">',
      '<td style="padding:11px 12px;font-weight:700;">Total</td>',
      `<td style="padding:11px 12px;text-align:center;font-weight:700;">${yTotal}</td>`,
      `<td style="padding:11px 12px;text-align:center;font-weight:700;">${tTotal}</td>`,
      `<td style="padding:11px 12px;text-align:center;font-weight:800;color:${totalDiffColor};">${totalSign}</td>`,
      '</tr>',
      '</tbody>',
      '</table>',
      '</div>',
      '</div>',
    ].join('');
  }

  private async runDailySummaryForProject(projectId: string, triggerMode: 'cron' | 'manual') {
    const trace = `[daily-summary][${triggerMode}]`;
    const project = await this.prisma.bridgeProject.findUnique({ where: { id: projectId } });
    if (!project) {
      return { ok: false, skipped: true, reason: 'project not found' as const };
    }
    if (!project.reportRootMessageId) {
      return { ok: false, skipped: true, reason: 'missing root report message id' as const };
    }
    if (!project.gitlabProjectPath) {
      return { ok: false, skipped: true, reason: 'missing gitlabProjectPath' as const };
    }
    const today = this.getReportDateInVietnam();
    const existed = await this.prisma.dailySummaryReportLog.findUnique({
      where: { projectId_reportDate: { projectId, reportDate: today } },
    });
    if (existed) {
      await this.logWithFile(
        'log',
        `${trace} skipped duplicate projectId=${projectId} reportDate=${today}`,
      );
      return { ok: true, skipped: true, reason: 'already sent for date' as const };
    }
    const yesterday = this.getPrevDateString(today);
    const todayCounts = await this.fetchGitlabDailyCounts(project.gitlabProjectPath);
    const yesterdayLog = await this.prisma.dailySummaryReportLog.findUnique({
      where: { projectId_reportDate: { projectId, reportDate: yesterday } },
    });
    const yesterdayPayload =
      (yesterdayLog?.payload as { todayCounts?: DailyTicketCounts } | null)?.todayCounts ?? null;
    const yesterdayCounts = yesterdayPayload ?? this.emptyDailyCounts();
    const html = this.buildDailySummaryHtml({
      projectName: project.name,
      repo: project.githubRepo ?? '',
      today,
      todayCounts,
      yesterdayCounts,
    });
    await this.teams.sendReplyToMessage({
      teamId: project.teamId,
      channelId: project.channelId,
      rootMessageId: project.reportRootMessageId,
      html,
      mentionEmails: [],
    });
    const payload = {
      todayCounts,
      yesterdayCounts,
      yesterdayDate: yesterday,
      generatedAt: new Date().toISOString(),
    };
    await this.prisma.dailySummaryReportLog.create({
      data: {
        projectId,
        reportDate: today,
        triggerMode,
        payload,
      },
    });
    await this.logWithFile(
      'log',
      `${trace} sent projectId=${projectId} reportDate=${today} totals=${JSON.stringify(todayCounts)}`,
    );
    return {
      ok: true,
      sent: true,
      projectId,
      reportDate: today,
      triggerMode,
      todayCounts,
      yesterdayCounts,
    };
  }

  private buildDeployReplyHtml(params: {
    projectName: string;
    repo: string;
    gitlabProjectPath: string;
    headBranch: string;
    headSha: string;
    issues: GitlabIssue[];
    issueIids: number[];
    inlineMentionsByIssue: Record<number, IssueLineMention[]>;
    invalidMessages: string[];
    missingIids: number[];
  }): string {
    const shortSha = params.headSha ? params.headSha.slice(0, 8) : '-';
    const missingSet = new Set(params.missingIids);
    const issueLines = params.issues.length
      ? `<ul>${params.issues
          .map((i) => {
            const m = params.inlineMentionsByIssue[i.iid] ?? [];
            const mentions = m.map((x) => x.token).join(' ');
            const mentionPhrase = mentions
              ? ` Tester nắm thông tin nhé ${mentions}`
              : ' Tester nắm thông tin nhé.';
            return `<li>Ticket <a href="${escapeHtml(i.web_url)}">#${i.iid}</a> đã được deploy.${mentionPhrase}</li>`;
          })
          .join('')}</ul>`
      : params.issueIids.length
        ? `<ul>${params.issueIids.map((iid) => {
            const link = this.buildGitlabIssueUrl(params.gitlabProjectPath, iid);
            const text = `#${iid}`;
            const suffix = missingSet.has(iid) ? ' (không truy xuất được từ GitLab)' : '';
            return `<li>${link ? `<a href="${escapeHtml(link)}">${text}</a>` : text}${suffix}</li>`;
          }).join('')}</ul>`
        : '<p>Không tìm thấy ticket hợp lệ từ commit vừa deploy.</p>';

    const invalid = params.invalidMessages.length
      ? `<p>⚠️ Có commit chưa đúng format <code>issue-<iid>/...</code>: ${escapeHtml(params.invalidMessages.join(' | '))}</p>`
      : '';

    const missing = params.missingIids.length
      ? `<p>⚠️ Không tìm thấy issue GitLab cho IID: ${params.missingIids.join(', ')}</p>`
      : '';
    return `<p>✅ Deploy thành công cho dự án <strong>${escapeHtml(params.projectName)}</strong> (${escapeHtml(params.repo)}).</p><p>Branch: <strong>${escapeHtml(params.headBranch || '-')}</strong> • SHA: <code>${escapeHtml(shortSha)}</code></p>${issueLines}${missing}${invalid}`;
  }

  private buildDeployFailureReplyHtml(params: {
    projectName: string;
    repo: string;
    gitlabProjectPath: string;
    headBranch: string;
    headSha: string;
    issueIids: number[];
    invalidMessages: string[];
    conclusion: string;
    committerLogin: string;
    allowMentionToken: boolean;
  }): string {
    const shortSha = params.headSha ? params.headSha.slice(0, 8) : '-';
    const lines = params.issueIids.length
      ? `<ul>${params.issueIids
          .map((iid, idx) => {
            const link = this.buildGitlabIssueUrl(params.gitlabProjectPath, iid);
            const text = link
              ? `<a href="${escapeHtml(link)}">#${iid}</a>`
              : `#${iid}`;
            const token = `[[FAIL_COMMITTER:${iid}:${idx}]]`;
            const mentionText = params.allowMentionToken
              ? token
              : escapeHtml(params.committerLogin);
            return `<li>❌ Deploy thất bại cho ticket số ${text} ở link GitLab: ${text} do ${mentionText} commit.</li>`;
          })
          .join('')}</ul>`
      : `<p>❌ Deploy thất bại nhưng chưa parse được ticket hợp lệ từ commit message.</p>`;
    const invalid = params.invalidMessages.length
      ? `<p>⚠️ Commit chưa đúng format <code>issue-<iid>/...</code>: ${escapeHtml(params.invalidMessages.join(' | '))}</p>`
      : '';
    return `<p>❌ Deploy thất bại cho dự án <strong>${escapeHtml(params.projectName)}</strong> (${escapeHtml(params.repo)}).</p><p>Branch: <strong>${escapeHtml(params.headBranch || '-')}</strong> • SHA: <code>${escapeHtml(shortSha)}</code> • Conclusion: <strong>${escapeHtml(params.conclusion || 'failed')}</strong></p>${lines}${invalid}`;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
