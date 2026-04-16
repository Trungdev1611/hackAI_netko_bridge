import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GraphService } from '../graph/graph.service';

export interface SendChannelMessageResult {
  messageId: string;
  webUrl?: string;
}

export type InlineMentionInput = {
  token: string;
  email: string;
  fallbackText?: string;
};

/** Payload Graph POST /teams/{id}/channels/{id}/messages */
interface GraphChannelMessageBody {
  body: { contentType: string; content: string };
  mentions?: GraphMention[];
}

interface GraphMention {
  id: number;
  mentionText: string;
  mentioned: {
    user: { id: string; displayName: string; userIdentityType: string };
  };
}

@Injectable()
export class TeamsChannelService {
  private readonly log = new Logger(TeamsChannelService.name);

  constructor(
    private readonly graph: GraphService,
    private readonly config: ConfigService,
  ) {}

  isGraphConfigured(): boolean {
    return this.graph.isConfigured();
  }

  /** Có TEAMS_TEAM_ID + TEAMS_CHANNEL_ID trong .env (fallback khi không gửi kèm request). */
  hasEnvDefaults(): boolean {
    return Boolean(
      this.config.get<string>('TEAMS_TEAM_ID')?.trim() &&
        this.config.get<string>('TEAMS_CHANNEL_ID')?.trim(),
    );
  }

  getTargetHint(): { teamId: string; channelId: string } | null {
    const teamId = this.config.get<string>('TEAMS_TEAM_ID')?.trim();
    const channelId = this.config.get<string>('TEAMS_CHANNEL_ID')?.trim();
    if (!teamId || !channelId) return null;
    return { teamId, channelId };
  }

  private getFallbackTeam():
    | { id: string; displayName: string; description?: string }
    | null {
    const teamId = this.config.get<string>('TEAMS_TEAM_ID')?.trim();
    if (!teamId) return null;
    const displayName =
      this.config.get<string>('TEAMS_TEAM_DISPLAY_NAME')?.trim() ||
      'Team (mặc định .env)';
    return {
      id: teamId,
      displayName,
      description: 'Fallback từ .env khi không gọi được Graph /teams',
    };
  }

  private getFallbackChannel(teamId: string):
    | {
        id: string;
        displayName: string;
        description?: string;
        membershipType?: string;
      }
    | null {
    const envTeamId = this.config.get<string>('TEAMS_TEAM_ID')?.trim();
    const channelId = this.config.get<string>('TEAMS_CHANNEL_ID')?.trim();
    if (!envTeamId || !channelId || envTeamId !== teamId.trim()) return null;
    const displayName =
      this.config.get<string>('TEAMS_CHANNEL_DISPLAY_NAME')?.trim() ||
      'Channel (mặc định .env)';
    return {
      id: channelId,
      displayName,
      description: 'Fallback từ .env khi không gọi được Graph /channels',
    };
  }

  private isMentionDisabled(): boolean {
    const raw = this.config.get<string>('TEAMS_DISABLE_MENTION');
    return /^(1|true|yes|on)$/i.test((raw ?? '').trim());
  }

  private getGraphListTimeoutMs(): number {
    const raw = this.config.get<string>('GRAPH_LIST_TIMEOUT_MS')?.trim();
    const parsed = Number.parseInt(raw ?? '', 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    return 15_000;
  }

  /**
   * Liệt kê team trong tenant (GET /teams).
   * Cần quyền Application: Team.ReadBasic.All (hoặc tương đương).
   */
  async listTeams(): Promise<
    { id: string; displayName: string; description?: string }[]
  > {
    const client = this.graph.getClient();
    try {
      const res = (await client
        .api('/teams')
        .select('id,displayName,description')
        .top(999)
        .get()) as {
        value?: { id: string; displayName?: string; description?: string }[];
      };
      const list = res.value ?? [];
      return list.map((t) => ({
        id: t.id,
        displayName: t.displayName ?? t.id,
        description: t.description,
      }));
    } catch (e: unknown) {
      const fallback = this.getFallbackTeam();
      if (!fallback) {
        throw e instanceof Error ? e : new Error(String(e));
      }
      const msg = e instanceof Error ? e.message : String(e);
      this.log.warn(
        `GET /teams thất bại (${msg}). Trả về fallback team từ .env.`,
      );
      return [fallback];
    }
  }

  /**
   * Liệt kê channel của một team.
   * Cần quyền Application: Channel.ReadBasic.All (đọc tên channel) hoặc rộng hơn.
   */
  async listChannels(
    teamId: string,
  ): Promise<
    { id: string; displayName: string; description?: string; membershipType?: string }[]
  > {
    const tid = teamId.trim();
    if (!tid) {
      throw new Error('Thiếu teamId');
    }
    const client = this.graph.getClient();
    const path = `/teams/${encodeURIComponent(tid)}/channels`;

    type Row = {
      id: string;
      displayName?: string;
      description?: string;
      membershipType?: string;
    };
    type Page = { value?: Row[]; '@odata.nextLink'?: string };

    const mapRows = (list: Row[]) =>
      list
        .filter((c) => typeof c?.id === 'string' && c.id.length > 0)
        .map((c) => ({
          id: c.id,
          displayName: c.displayName ?? c.id,
          description: c.description,
          membershipType: c.membershipType,
        }));

    const toApiPath = (nextLink: string): string => {
      return nextLink
        .replace(/^https:\/\/graph\.microsoft\.com\/v1\.0/i, '')
        .replace(/^https:\/\/graph\.microsoft\.com\/beta/i, '');
    };

    const fetchAllChannelPages = async (firstPath: string): Promise<Row[]> => {
      const all: Row[] = [];
      let next: string | undefined = firstPath;
      for (let p = 0; p < 25 && next; p++) {
        const segment = next.startsWith('http') ? toApiPath(next) : next;
        const page = (await this.graphGetWithTimeout<Page>(
          () => client.api(segment).get(),
          `Liệt kê channel (trang ${p + 1})`,
        )) as Page;
        if (page.value?.length) all.push(...page.value);
        const rawNext = page['@odata.nextLink'];
        next = rawNext
          ? rawNext.startsWith('http')
            ? toApiPath(rawNext)
            : rawNext
          : undefined;
      }
      return all;
    };

    try {
      const rows = await fetchAllChannelPages(path);
      return mapRows(rows);
    } catch (v1Err: unknown) {
      this.log.debug(
        `GET ${path} v1 thất bại: ${v1Err instanceof Error ? v1Err.message : v1Err}`,
      );
      try {
        const betaPath = `/beta/teams/${encodeURIComponent(tid)}/channels`;
        const rows = await fetchAllChannelPages(betaPath);
        return mapRows(rows);
      } catch (betaErr: unknown) {
        const fallback = this.getFallbackChannel(tid);
        if (!fallback) {
          throw v1Err instanceof Error ? v1Err : new Error(String(v1Err));
        }
        const msg = betaErr instanceof Error ? betaErr.message : String(betaErr);
        this.log.warn(
          `GET /teams/${tid}/channels thất bại (${msg}). Trả về fallback channel từ .env.`,
        );
        return [fallback];
      }
    }
  }

  /** Tránh treo vô hạn nếu Graph không phản hồi. */
  private graphGetWithTimeout<T>(run: () => Promise<T>, label: string): Promise<T> {
    const timeoutMs = this.getGraphListTimeoutMs();
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              `${label}: hết thời gian ${timeoutMs / 1000}s — kiểm tra mạng / Graph.`,
            ),
          ),
        timeoutMs,
      );
    });
    return Promise.race([run(), timeout]).finally(() => clearTimeout(timer!));
  }

  /**
   * Gửi tin nhắn HTML vào channel (cần quyền ChannelMessage.Send — Application).
   * Ưu tiên `teamId` / `channelId` từ request; không có thì dùng .env.
   */
  async sendChannelMessage(params: {
    html: string;
    mentionEmails?: string[];
    inlineMentions?: InlineMentionInput[];
    teamId?: string;
    channelId?: string;
  }): Promise<SendChannelMessageResult> {
    const { teamId, channelId } = this.resolveTeamChannel(
      params.teamId,
      params.channelId,
    );
    const client = this.graph.getClient();
    const body = await this.buildMessageBody(
      params.html,
      params.mentionEmails ?? [],
      params.inlineMentions ?? [],
    );
    const path = `/teams/${teamId}/channels/${channelId}/messages`;
    const res = (await client.api(path).post(body)) as {
      id?: string;
      webUrl?: string;
    };
    if (!res.id) {
      throw new Error('Graph không trả về id tin nhắn');
    }
    return { messageId: res.id, webUrl: res.webUrl };
  }

  /**
   * Reply vào một bài post trong channel (thread).
   * @see https://learn.microsoft.com/en-us/graph/api/channel-post-messagereply
   */
  async sendReplyToMessage(params: {
    teamId?: string;
    channelId?: string;
    rootMessageId: string;
    html: string;
    mentionEmails?: string[];
    inlineMentions?: InlineMentionInput[];
  }): Promise<SendChannelMessageResult> {
    const { teamId, channelId } = this.resolveTeamChannel(
      params.teamId,
      params.channelId,
    );
    const mid = params.rootMessageId.trim();
    if (!mid) {
      throw new Error('Thiếu rootMessageId');
    }
    const client = this.graph.getClient();
    const body = await this.buildMessageBody(
      params.html,
      params.mentionEmails ?? [],
      params.inlineMentions ?? [],
    );
    const path = `/teams/${teamId}/channels/${channelId}/messages/${encodeURIComponent(mid)}/replies`;
    const res = (await client.api(path).post(body)) as {
      id?: string;
      webUrl?: string;
    };
    if (!res.id) {
      throw new Error('Graph không trả về id reply');
    }
    return { messageId: res.id, webUrl: res.webUrl };
  }

  private resolveTeamChannel(teamId?: string, channelId?: string): {
    teamId: string;
    channelId: string;
  } {
    const fromEnv = this.getTargetHint();
    const tid = teamId?.trim() || fromEnv?.teamId;
    const cid = channelId?.trim() || fromEnv?.channelId;
    if (!tid || !cid) {
      throw new Error(
        'Cần chọn team và channel trên giao diện, hoặc đặt TEAMS_TEAM_ID và TEAMS_CHANNEL_ID trong .env',
      );
    }
    return { teamId: tid, channelId: cid };
  }

  private async buildMessageBody(
    html: string,
    mentionEmails: string[],
    inlineMentions: InlineMentionInput[],
  ): Promise<GraphChannelMessageBody> {
    const incoming = [...new Set(mentionEmails.map((e) => e.trim()).filter(Boolean))];
    const inlineIncoming = inlineMentions
      .map((x) => ({
        token: x.token.trim(),
        email: x.email.trim(),
        fallbackText: (x.fallbackText ?? '').trim(),
      }))
      .filter((x) => x.token && x.email);
    const emails = this.isMentionDisabled() ? [] : incoming;
    const inline = this.isMentionDisabled() ? [] : inlineIncoming;
    if (incoming.length + inlineIncoming.length > 0 && emails.length + inline.length === 0) {
      this.log.warn(
        'TEAMS_DISABLE_MENTION đang bật: bỏ qua mentionEmails và gửi message không mention.',
      );
    }
    const mentions: GraphMention[] = [];
    let content = html.trim();
    const mentionedEmailKeys = new Set<string>();

    for (const im of inlineIncoming) {
      if (!inline.length) {
        content = content.split(im.token).join(escapeHtml(im.fallbackText || im.email));
      }
    }

    for (let i = 0; i < inline.length; i++) {
      const im = inline[i];
      const email = im.email;
      const user = await this.findUserByEmail(email);
      if (!user) {
        this.log.warn(`Không tìm thấy user Azure AD với mail/UPN: ${email}; fallback plain text`);
        content = content
          .split(im.token)
          .join(escapeHtml(im.fallbackText || email));
        continue;
      }
      const displayName = user.displayName ?? email;
      mentions.push({
        id: mentions.length,
        mentionText: displayName,
        mentioned: {
          user: {
            id: user.id,
            displayName,
            userIdentityType: 'aadUser',
          },
        },
      });
      const mentionId = mentions.length - 1;
      content = content
        .split(im.token)
        .join(`<at id="${mentionId}">${escapeHtml(displayName)}</at>`);
      mentionedEmailKeys.add(email.toLowerCase());
    }

    let extraHtml = '';
    const topEmails = emails.filter((e) => !mentionedEmailKeys.has(e.trim().toLowerCase()));
    for (let i = 0; i < topEmails.length; i++) {
      const email = topEmails[i];
      const user = await this.findUserByEmail(email);
      if (!user) {
        throw new Error(`Không tìm thấy user Azure AD với mail/UPN: ${email}`);
      }
      const displayName = user.displayName ?? email;
      mentions.push({
        id: mentions.length,
        mentionText: displayName,
        mentioned: {
          user: {
            id: user.id,
            displayName,
            userIdentityType: 'aadUser',
          },
        },
      });
      const mentionId = mentions.length - 1;
      extraHtml += `<span><at id="${mentionId}">${escapeHtml(displayName)}</at></span>${i < topEmails.length - 1 ? ' ' : ''}`;
    }

    if (topEmails.length) {
      content = `<p>${extraHtml}</p>${content}`;
    }

    const body: GraphChannelMessageBody = {
      body: { contentType: 'html', content: content },
    };
    if (mentions.length) {
      body.mentions = mentions;
    }
    return body;
  }

  private async findUserByEmail(
    email: string,
  ): Promise<{ id: string; displayName?: string } | null> {
    const client = this.graph.getClient();
    const safe = email.replace(/'/g, "''");
    const filters = [
      `mail eq '${safe}'`,
      `userPrincipalName eq '${safe}'`,
    ];
    for (const f of filters) {
      const res = (await client
        .api('/users')
        .filter(f)
        .top(1)
        .select('id,displayName,mail,userPrincipalName')
        .get()) as { value?: { id: string; displayName?: string }[] };
      const u = res.value?.[0];
      if (u?.id) return u;
    }
    return null;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
