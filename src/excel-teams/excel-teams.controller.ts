import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  BadRequestException,
} from '@nestjs/common';
import { ExcelTeamsService } from './excel-teams.service';
import { GraphService } from '../graph/graph.service';

@Controller('excel')
export class ExcelTeamsController {
  constructor(
    private readonly excel: ExcelTeamsService,
    private readonly graph: GraphService,
  ) {}

  private resolveDriveItem(driveId?: string, itemId?: string): {
    driveId: string;
    itemId: string;
  } {
    if (driveId && itemId) {
      return { driveId, itemId };
    }
    if (!driveId && !itemId) {
      return this.excel.getDefaultDriveAndItem();
    }
    throw new BadRequestException(
      'Cần cả driveId và itemId (query), hoặc không truyền gì để dùng EXCEL_DRIVE_ID / EXCEL_ITEM_ID',
    );
  }

  @Get('status')
  status() {
    return {
      graphConfigured: this.graph.isConfigured(),
      hint: this.graph.isConfigured()
        ? 'Gọi GET /excel/worksheets hoặc GET /excel/used-range'
        : 'Cấu hình GRAPH_* và EXCEL_* trong .env',
    };
  }

  /** Dán link SharePoint/OneDrive (chia sẻ file Excel) → driveId + itemId */
  @Post('resolve')
  @HttpCode(200)
  async resolve(@Body() body: { sharingUrl?: string }) {
    const url = body?.sharingUrl?.trim();
    if (!url) {
      throw new BadRequestException('Thiếu sharingUrl trong body JSON');
    }
    try {
      return await this.excel.resolveSharingUrl(url);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new BadRequestException(
        `Không resolve được link: ${msg}. Kiểm tra quyền Files.Read.All và link còn hiệu lực.`,
      );
    }
  }

  /** Liệt kê sheet — driveId/itemId có thể truyền query hoặc dùng env */
  @Get('worksheets')
  async worksheets(
    @Query('driveId') driveId?: string,
    @Query('itemId') itemId?: string,
  ) {
    if (driveId && itemId) {
      return this.excel.listWorksheets(driveId, itemId);
    }
    if (driveId || itemId) {
      throw new BadRequestException(
        'Cần cả driveId và itemId, hoặc đặt EXCEL_DRIVE_ID và EXCEL_ITEM_ID trong .env',
      );
    }
    const { driveId: d, itemId: i } = this.excel.getDefaultDriveAndItem();
    return this.excel.listWorksheets(d, i);
  }

  /** Đọc vùng có dữ liệu (đã giới hạn theo EXCEL_MAX_* hoặc query maxRows/maxCols) */
  @Get('used-range')
  @Header('Cache-Control', 'no-store')
  async usedRange(
    @Query('worksheet') worksheet: string,
    @Query('driveId') driveId?: string,
    @Query('itemId') itemId?: string,
    @Query('maxRows') maxRows?: string,
    @Query('maxCols') maxCols?: string,
  ) {
    if (!worksheet?.trim()) {
      throw new BadRequestException('Thiếu query worksheet (tên tab Excel)');
    }
    const { driveId: d, itemId: i } = this.resolveDriveItem(driveId, itemId);
    const mr = maxRows ? parseInt(maxRows, 10) : undefined;
    const mc = maxCols ? parseInt(maxCols, 10) : undefined;
    if (mr !== undefined && (Number.isNaN(mr) || mr < 1)) {
      throw new BadRequestException('maxRows phải là số >= 1');
    }
    if (mc !== undefined && (Number.isNaN(mc) || mc < 1)) {
      throw new BadRequestException('maxCols phải là số >= 1');
    }
    return this.excel.readUsedRange(d, i, worksheet.trim(), {
      maxRows: mr,
      maxCols: mc,
    });
  }

  /** Đọc vùng cố định, ví dụ range=A1:J100 */
  @Get('range')
  async range(
    @Query('worksheet') worksheet: string,
    @Query('address') address: string,
    @Query('driveId') driveId?: string,
    @Query('itemId') itemId?: string,
  ) {
    if (!worksheet?.trim() || !address?.trim()) {
      throw new BadRequestException(
        'Cần worksheet và address (ví dụ address=A1:H200)',
      );
    }
    const { driveId: d, itemId: i } = this.resolveDriveItem(driveId, itemId);
    return this.excel.readRange(d, i, worksheet.trim(), address.trim());
  }
}
