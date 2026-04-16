import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  BadRequestException,
} from '@nestjs/common';
import { TeamsChannelService } from './teams-channel.service';

@Controller('teams')
export class TeamsChannelController {
  constructor(private readonly teams: TeamsChannelService) {}

  /** Danh sách team (để copy TEAMS_TEAM_ID) */
  @Get('list-teams')
  async listTeams() {
    try {
      const teams = await this.teams.listTeams();
      return { value: teams };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new BadRequestException(
        `Không liệt kê được team: ${msg}. `, //Thử thêm Team.ReadBasic.All (Application).
      );
    }
  }

  /** Danh sách channel của team (để copy TEAMS_CHANNEL_ID) */
  @Get('list-channels')
  async listChannels(@Query('teamId') teamId?: string) {
    if (!teamId?.trim()) {
      throw new BadRequestException('Thiếu query teamId');
    }
    try {
      const channels = await this.teams.listChannels(teamId.trim());
      return { value: channels };
    } catch (e: unknown) {

      const msg = e instanceof Error ? e.message : String(e);
      throw new BadRequestException(
        `Không liệt kê được channel: ${msg}. Thử thêm Channel.ReadBasic.All (Application).`,
      );
    }
  }

  @Get('send-status')
  sendStatus() {
    return {
      graphConfigured: this.teams.isGraphConfigured(),
      hasEnvDefaults: this.teams.hasEnvDefaults(),
      hint:
        'Chọn team → channel, hoặc TEAMS_* trong .env. Client credentials: Graph yêu cầu Teamwork.Migrate.All để POST tin vào channel (xem README).',
    };
  }

  @Post('channel-messages')
  @HttpCode(200)
  async sendChannelMessage(
    @Body()
    body: {
      html?: string;
      mentionEmails?: string[];
      teamId?: string;
      channelId?: string;
    },
  ) {
    const html = body?.html?.trim();
    if (!html) {
      throw new BadRequestException('Thiếu html trong body');
    }
    if (html.length > 120_000) {
      throw new BadRequestException('html quá dài (tối đa ~120k ký tự)');
    }
    try {
      return await this.teams.sendChannelMessage({
        html,
        mentionEmails: body.mentionEmails,
        teamId: body.teamId,
        channelId: body.channelId,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      const migrateHint =
        /Teamwork\.Migrate|Missing role permissions/i.test(msg)
          ? ' Với app-only (client secret), cần Application permission Teamwork.Migrate.All + admin consent — Group.ReadWrite.All không áp dụng cho POST channel messages.'
          : '';
      throw new BadRequestException(
        `Gửi Teams thất bại: ${msg}.${migrateHint} Kiểm tra team/channel hoặc TEAMS_* trong .env.`,
      );
    }
  }
}
