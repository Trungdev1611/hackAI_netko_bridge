import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { ExcelTeamsService } from '../excel-teams/excel-teams.service';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeamsChannelService } from '../teams-channel/teams-channel.service';
import {
  groupRowsByScreen,
  isResolvedStatus,
  parseTaskGrid,
  uniqueNicknames,
  type ParsedTaskRow,
} from './excel-task-parser';

type MessageToneKey = 'energetic' | 'snappy' | 'professional' | 'funny';

const MESSAGE_TONE_OPTIONS: {
  key: MessageToneKey;
  label: string;
  description: string;
}[] = [
  { key: 'energetic', label: 'Năng lượng cao', description: 'Hào hứng, khích lệ, giàu emoji.' },
  { key: 'snappy', label: 'Trẻ trung ngắn gọn', description: 'Súc tích, nhanh, thân thiện.' },
  { key: 'professional', label: 'Chuyên nghiệp tích cực', description: 'Chỉn chu, rõ ràng, vẫn tích cực.' },
  { key: 'funny', label: 'Hài hước', description: 'Vui nhộn, dí dỏm, vẫn rõ ràng công việc.' },
];

@Injectable()
export class TaskTrackingService {
  private readonly log = new Logger(TaskTrackingService.name);
  private static readonly MAX_MENTIONS_PER_POST = 5;
  private lastMissingTableWarnAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly excel: ExcelTeamsService,
    private readonly teams: TeamsChannelService,
    private readonly graph: GraphService,
    private readonly config: ConfigService,
  ) {}

  listAll() {
    return this.prisma.taskTracking.findMany({ orderBy: { screenName: 'asc' } });
  }

  listTemplates() {
    return { options: MESSAGE_TONE_OPTIONS, defaultKey: this.resolveToneKey() };
  }

  private resolveToneKey(raw?: string): MessageToneKey {
    const key = (raw ?? this.config.get<string>('TASK_MESSAGE_TONE') ?? '').trim().toLowerCase();
    if (
      key === 'snappy' ||
      key === 'professional' ||
      key === 'energetic' ||
      key === 'funny'
    ) {
      return key;
    }
    return 'energetic';
  }

  async scanMissingAssignees(params: { driveId: string; itemId: string; worksheetName: string; }): Promise<{ allNicknames: string[]; missingNicknames: string[]; parseErrors: string[]; }> {
    const range = await this.excel.readUsedRange(params.driveId, params.itemId, params.worksheetName.trim());
    const parsed = parseTaskGrid(range.values);
    if (parsed.errors.length) return { allNicknames: [], missingNicknames: [], parseErrors: parsed.errors };
    const all = uniqueNicknames(parsed.rows);
    if (!all.length) return { allNicknames: [], missingNicknames: [], parseErrors: [] };
    const existing = await this.prisma.userMapping.findMany({ where: { nickname: { in: all } }, select: { nickname: true } });
    const have = new Set(existing.map((e) => e.nickname));
    return { allNicknames: all, missingNicknames: all.filter((n) => !have.has(n)), parseErrors: [] };
  }

  async previewPublishThreads(params: { driveId: string; itemId: string; worksheetName: string; toneKey?: string; }): Promise<{ previews: { screenName: string; html: string; mentionEmails: string[]; staffListLine: string; willCreate: boolean; skipReason: string | null; }[]; parseErrors: string[]; missingNicknames: string[]; }> {
    if (!this.graph.isConfigured()) throw new BadRequestException('Graph chua cau hinh');
    const toneKey = this.resolveToneKey(params.toneKey);
    const range = await this.excel.readUsedRange(params.driveId, params.itemId, params.worksheetName.trim());
    const parsed = parseTaskGrid(range.values);
    if (parsed.errors.length) return { previews: [], parseErrors: parsed.errors, missingNicknames: [] };
    const scan = await this.scanMissingAssignees(params);
    const byScreen = groupRowsByScreen(parsed.rows);
    const previews: { screenName: string; html: string; mentionEmails: string[]; staffListLine: string; willCreate: boolean; skipReason: string | null; }[] = [];

    for (const [screenName, rows] of byScreen) {
      const existing = await this.prisma.taskTracking.findUnique({ where: { screenName } });
      previews.push({
        screenName,
        html: this.buildMainPostHtml(screenName, rows, toneKey),
        mentionEmails: await this.collectEmailsForRows(rows),
        staffListLine: this.buildStaffListLine(rows),
        willCreate: !existing,
        skipReason: existing ? 'Da co thread trong DB (se bo qua khi gui)' : null,
      });
    }

    return { previews, parseErrors: [], missingNicknames: scan.missingNicknames };
  }

  async publishScreenThreads(params: { driveId: string; itemId: string; worksheetName: string; teamId?: string; channelId?: string; toneKey?: string; }): Promise<{ created: string[]; skipped: string[]; errors: { screenName: string; error: string }[]; }> {
    if (!this.graph.isConfigured()) throw new BadRequestException('Graph chua cau hinh');
    const toneKey = this.resolveToneKey(params.toneKey);
    const range = await this.excel.readUsedRange(params.driveId, params.itemId, params.worksheetName.trim());
    const parsed = parseTaskGrid(range.values);
    if (parsed.errors.length) {
      throw new HttpException({ statusCode: HttpStatus.BAD_REQUEST, message: 'Khong parse duoc sheet - kiem tra header cot.', parseErrors: parsed.errors }, HttpStatus.BAD_REQUEST);
    }

    const byScreen = groupRowsByScreen(parsed.rows);
    const created: string[] = [];
    const skipped: string[] = [];
    const errors: { screenName: string; error: string }[] = [];

    for (const [screenName, rows] of byScreen) {
      const existing = await this.prisma.taskTracking.findUnique({ where: { screenName } });
      if (existing) { skipped.push(screenName); continue; }
      try {
        const resolvedTeam = params.teamId?.trim() || this.config.get<string>('TEAMS_TEAM_ID')?.trim();
        const resolvedChannel = params.channelId?.trim() || this.config.get<string>('TEAMS_CHANNEL_ID')?.trim();
        if (!resolvedTeam || !resolvedChannel) throw new Error('Thieu teamId/channelId (request hoac TEAMS_* trong .env)');

        const sent = await this.teams.sendChannelMessage({
          html: this.buildMainPostHtml(screenName, rows, toneKey),
          mentionEmails: await this.collectEmailsForRows(rows),
          teamId: resolvedTeam,
          channelId: resolvedChannel,
        });

        await this.prisma.taskTracking.create({
          data: {
            screenName,
            messageId: sent.messageId,
            channelId: resolvedChannel,
            teamId: resolvedTeam,
            toneKey,
            driveId: params.driveId,
            itemId: params.itemId,
            worksheetName: params.worksheetName.trim(),
            resolvedTasks: [],
            isFinalResolved: false,
          },
        });
        created.push(screenName);
      } catch (e: unknown) {
        errors.push({ screenName, error: e instanceof Error ? e.message : String(e) });
      }
    }

    return { created, skipped, errors };
  }

  async processMilestones(): Promise<{ processed: number; log: string[] }> {
    if (!this.graph.isConfigured()) return { processed: 0, log: ['Graph chua cau hinh - bo qua milestone'] };

    let tracks: Awaited<ReturnType<PrismaService['taskTracking']['findMany']>>;
    try {
      tracks = await this.prisma.taskTracking.findMany({ where: { isFinalResolved: false } });
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2021') {
        const now = Date.now();
        if (now - this.lastMissingTableWarnAt > 30 * 60 * 1000) {
          this.lastMissingTableWarnAt = now;
          this.log.warn(
            'Bảng TaskTracking chưa có trên Postgres - chạy prisma migrate deploy',
          );
        }
        return { processed: 0, log: ['Thieu bang DB - chay prisma migrate deploy'] };
      }
      throw e;
    }

    const log: string[] = [];
    let processed = 0;

    for (const track of tracks) {
      try {
        const toneKey = this.resolveToneKey(track.toneKey);
        const parsed = parseTaskGrid((await this.excel.readUsedRange(track.driveId, track.itemId, track.worksheetName)).values);
        if (parsed.errors.length) { log.push(`${track.screenName}: ${parsed.errors.join('; ')}`); continue; }

        const screenRows = groupRowsByScreen(parsed.rows).get(track.screenName) ?? [];
        if (!screenRows.length) { log.push(`${track.screenName}: khong con dong du lieu`); continue; }

        const resolved = [...track.resolvedTasks];
        for (const row of screenRows) {
          if (!isResolvedStatus(row.statusRaw)) continue;
          const key = row.taskKey.trim().toUpperCase();
          if (!key || resolved.includes(key)) continue;

          const completedEmail = await this.collectEmailForNickname(row.assigneeNickname);
          const nextRoles = this.getTransitionTargetRoles(key);
          const nextEmails = await this.collectEmailsForRoles(screenRows, nextRoles);
          const mentionEmails = [...new Set([completedEmail, ...nextEmails].filter(Boolean))] as string[];

          await this.teams.sendReplyToMessage({
            teamId: track.teamId,
            channelId: track.channelId,
            rootMessageId: track.messageId,
            mentionEmails,
            html: this.buildMilestoneReplyHtml({ taskKey: key, assigneeNickname: row.assigneeNickname.trim() || '-', nextRoles, toneKey }),
          });

          await this.prisma.taskTracking.update({ where: { screenName: track.screenName }, data: { resolvedTasks: { push: key } } });
          resolved.push(key);
          processed++;
        }

        if (screenRows.length > 0 && screenRows.every((r) => isResolvedStatus(r.statusRaw)) && !track.isFinalResolved) {
          const allMentionEmails = await this.collectEmailsForRows(
            screenRows,
            TaskTrackingService.MAX_MENTIONS_PER_POST,
          );
          await this.teams.sendReplyToMessage({
            teamId: track.teamId,
            channelId: track.channelId,
            rootMessageId: track.messageId,
            mentionEmails: allMentionEmails,
            html: `<p>🎉 All, màn hình hiện tại đã resolved toàn bộ steps.</p><p>Thông báo để cả nhà nắm thông tin nhaaaaaaa</p>`,
          });
          await this.prisma.taskTracking.update({ where: { screenName: track.screenName }, data: { isFinalResolved: true } });
          processed++;
        }
      } catch (e: unknown) {
        this.log.warn(`${track.screenName}: ${e instanceof Error ? e.message : e}`);
        log.push(`${track.screenName}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    return { processed, log };
  }

  // Runner entrypoint allows queue workers to execute milestone logic without duplicating code.
  async runMilestoneRunner(triggerMode: 'cron' | 'manual' | 'queue') {
    const trace = `[task-milestone][${triggerMode}]`;
    const result = await this.processMilestones();
    if (result.processed > 0) {
      this.log.log(`${trace} processed=${result.processed}`);
    }
    if (result.log.length) {
      this.log.warn(`${trace} details=${result.log.join(' | ')}`);
    }
    return result;
  }

  private normalizeRoleKey(taskKey: string): string {
    const key = taskKey.trim().toUpperCase();
    if (key === 'TESTER' || key === 'QA') return 'TEST';
    return key;
  }

  private getTransitionTargetRoles(resolvedKey: string): string[] {
    const from = this.normalizeRoleKey(resolvedKey);
    if (from === 'BA') return ['FE', 'BE'];
    if (from === 'BE') return ['FE'];
    if (from === 'FE') return ['TEST'];
    return [];
  }

  private async collectEmailForNickname(nickname: string): Promise<string | null> {
    const nick = nickname.trim();
    if (!nick) return null;
    const u = await this.prisma.userMapping.findFirst({ where: { nickname: { equals: nick, mode: 'insensitive' } }, select: { email: true } });
    return u?.email?.trim() || null;
  }

  private async collectEmailsForRoles(rows: ParsedTaskRow[], roles: string[]): Promise<string[]> {
    if (!roles.length) return [];
    const roleSet = new Set(roles.map((r) => this.normalizeRoleKey(r)));
    return this.collectEmailsForRows(rows.filter((r) => roleSet.has(this.normalizeRoleKey(r.taskKey))));
  }

  private async collectEmailsForRows(rows: ParsedTaskRow[], limit = TaskTrackingService.MAX_MENTIONS_PER_POST): Promise<string[]> {
    const nicknames = [...new Set(rows.map((r) => r.assigneeNickname.trim()).filter(Boolean))];
    const emails: string[] = [];
    const seen = new Set<string>();
    for (const nick of nicknames) {
      if (emails.length >= limit) break;
      const u = await this.prisma.userMapping.findFirst({ where: { nickname: { equals: nick, mode: 'insensitive' } } });
      if (!u?.email) continue;
      const key = u.email.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      emails.push(u.email.trim());
    }
    return emails;
  }

  private buildStaffListLine(rows: ParsedTaskRow[]): string {
    return rows
      .map((r) => `${r.taskKey.trim().toUpperCase()} - ${r.assigneeNickname.trim() || '-'}`)
      .join('\n');
  }

  private renderEveryoneText(rows: ParsedTaskRow[]): string {
    const everyone = [...new Set(rows.map((r) => r.assigneeNickname.trim()).filter(Boolean))];
    const fallback = everyone.length
      ? everyone
          .map((n) => `<strong style="color:#2563eb;">${escapeHtml(n)}</strong>`)
          .join(', ')
      : '<strong>mọi người</strong>';
    const tpl = this.config.get<string>('TASK_MAIN_POST_EVERYONE_TEXT_TEMPLATE')?.trim() || '{{everyoneText}}';
    return tpl.replaceAll('{{everyoneText}}', fallback);
  }

  private renderScreenName(screenName: string): string {
    const tpl = this.config.get<string>('TASK_MAIN_POST_SCREEN_NAME_TEMPLATE')?.trim() || ' {{screenName}}';
    return tpl.replaceAll('{{screenName}}', escapeHtml(screenName));
  }

  private buildMainPostHtml(screenName: string, rows: ParsedTaskRow[], toneKey: MessageToneKey): string {
    const everyoneText = this.renderEveryoneText(rows);
    const screenNameText = this.renderScreenName(screenName);

    const openCard =
      '<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:0;background-color:#f8f9fa;border-left:5px solid #6264A7;border-radius:12px;overflow:hidden;"><tr><td style="padding:20px 22px;color:#242424;font-family:Segoe UI,Tahoma,sans-serif;border-radius:12px;">';
    const closeCard = '</td></tr></table>';

    if (toneKey === 'snappy') {
      return `${openCard}<h3 style="margin:0 0 8px;font-size:16px;line-height:1.35;color:#242424;">🎯 New thread cho ${screenNameText}</h3><p style="margin:0;font-size:14px;line-height:1.55;color:#242424;">${everyoneText} cùng vào nhịp nhé! Tất cả update tập trung tại đây để theo dõi nhanh hơn.</p>${closeCard}`;
    }
    if (toneKey === 'professional') {
      return `${openCard}<h3 style="margin:0 0 8px;font-size:16px;line-height:1.35;color:#242424;">📣 Post cập nhật tình hình</h3><p style="margin:0;font-size:14px;line-height:1.55;color:#242424;">${everyoneText}, màn hình <strong>${screenNameText}</strong> đã sẵn sàng theo dõi trên thread này.</p><p style="margin:9px 0 0;font-size:14px;line-height:1.55;color:#242424;">🔄 Vui lòng cập nhật trạng thái thường xuyên để luồng BA → FE/BE → TEST luôn thông suốt.</p>${closeCard}`;
    }
    if (toneKey === 'funny') {
      return `${openCard}<h3 style="margin:0 0 8px;font-size:16px;line-height:1.35;color:#242424;">😂 Kích hoạt chế độ “đánh task không trượt phát nào”</h3><p style="margin:0;font-size:14px;line-height:1.55;color:#242424;">${everyoneText} ơi, mình mở thread riêng cho: <span style="display:inline-block;background-color:#e9f3ff;color:#0078d4;padding:2px 8px;border-radius:6px;font-weight:700;">${screenNameText}</span></p><p style="margin:9px 0 0;font-size:14px;line-height:1.55;color:#242424;">💬 Có vướng mắc / cập nhật tiến độ thì reply trực tiếp tại thread này nhé. Chốt task gọn lẹ nàoooo</p>${closeCard}`;
    }
    return `${openCard}<h3 style="margin:0 0 8px;font-size:16px;line-height:1.35;color:#242424;">🚀 Bắt đầu theo dõi task cho màn hình mới!</h3><p style="margin:0;font-size:14px;line-height:1.55;color:#242424;">${everyoneText} ơi, mình mở thread riêng cho: <span style="display:inline-block;background-color:#e9f3ff;color:#0078d4;padding:2px 8px;border-radius:6px;font-weight:700;">${screenNameText}</span></p><p style="margin:9px 0 0;font-size:14px;line-height:1.55;color:#242424;">💬 Có vướng mắc / cập nhật tiến độ thì reply trực tiếp tại thread này nhé. Chốt task gọn lẹ nàoooo</p>${closeCard}`;
  }

  private buildMilestoneReplyHtml(params: { taskKey: string; assigneeNickname: string; nextRoles: string[]; toneKey: MessageToneKey; }): string {
    const nextText = params.nextRoles.length
      ? ` Mọi người để ý và tiếp tục công việc nhé (${params.nextRoles.join(', ')})`
      : ' Mọi người để ý và tiếp tục công việc nhé';
    if (params.toneKey === 'funny')
      return `<p>✅ <strong>${escapeHtml(params.taskKey)}</strong> (${escapeHtml(params.assigneeNickname)}) đã hoàn thành.${escapeHtml(nextText)} 😎</p>`;
    if (params.toneKey === 'snappy')
      return `<p>✅ <strong>${escapeHtml(params.taskKey)}</strong> (${escapeHtml(params.assigneeNickname)}) đã hoàn thành.${escapeHtml(nextText)} 🚀</p>`;
    if (params.toneKey === 'professional')
      return `<p>✅ <strong>${escapeHtml(params.taskKey)}</strong> (${escapeHtml(params.assigneeNickname)}) đã hoàn thành.${escapeHtml(nextText)} 💪</p>`;
    return `<p>✅ <strong>${escapeHtml(params.taskKey)}</strong> (${escapeHtml(params.assigneeNickname)}) đã hoàn thành.${escapeHtml(nextText)} ⚡</p>`;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
