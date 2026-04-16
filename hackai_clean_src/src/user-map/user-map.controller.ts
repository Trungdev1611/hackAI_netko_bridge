import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { UserMapService } from './user-map.service';

@Controller('nickname-map')
export class UserMapController {
  constructor(private readonly userMap: UserMapService) {}

  @Get()
  list() {
    return this.userMap.listMappings();
  }

  /**
   * Popup map thiếu: [{ nickname, email }] — tra Graph rồi lưu microsoftId.
   */
  @Post('bulk-upsert')
  bulkUpsert(
    @Body() body: { mappings?: { nickname: string; email: string }[] },
  ) {
    return this.userMap.bulkUpsertFromEmails(body?.mappings ?? []);
  }

  /** User trong Azure AD (trang đầu, tối đa 500) — cần User.Read.All */
  @Get('azure-users')
  azureUsers(@Query('top') topRaw?: string) {
    const n = parseInt(topRaw ?? '80', 10);
    const top = Number.isFinite(n) ? n : 80;
    return this.userMap.listAzureUsersPreview(top);
  }

  /** Đồng bộ từ Microsoft Graph (cần User.Read.All + Graph đã cấu hình) */
  @Post('sync')
  sync() {
    return this.userMap.syncFromGraph();
  }

  /** Chỉ ghi email đoán vào DB — không gọi Graph */
  @Post('seed-guesses')
  seedGuesses() {
    return this.userMap.seedGuessesOnly();
  }
}
