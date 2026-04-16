import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GraphService } from '../graph/graph.service';

/** Phản hồi range từ Graph Excel API (rút gọn) */
export interface ExcelRangeResult {
  worksheetName: string;
  address?: string;
  rowCount: number;
  columnCount: number;
  /** Hàng đầu có thể là header — xử lý phía trên */
  values: (string | number | boolean)[][];
  /** true nếu chỉ đọc một phần do giới hạn kích thước (sheet quá lớn) */
  truncated?: boolean;
}

@Injectable()
export class ExcelTeamsService {
  constructor(
    private readonly graph: GraphService,
    private readonly config: ConfigService,
  ) {}

  private basePath(driveId: string, itemId: string): string {
    return `/drives/${driveId}/items/${itemId}/workbook`;
  }

  /**
   * Liệt kê các sheet trong workbook (file .xlsx trên OneDrive/SharePoint).
   */
  async listWorksheets(driveId: string, itemId: string): Promise<
    { id: string; name: string; position: number }[]
  > {
    const client = this.graph.getClient();
    const path = `${this.basePath(driveId, itemId)}/worksheets`;
    const res = await client.api(path).get();
    const list = res.value ?? [];
    return list.map(
      (w: { id: string; name: string; position: number }) => ({
        id: w.id,
        name: w.name,
        position: w.position,
      }),
    );
  }

  /**
   * Đọc vùng đang có dữ liệu (usedRange) của một sheet.
   * Sheet lớn: không gọi usedRange trả full values (Graph báo payload vượt giới hạn);
   * chỉ lấy address/rowCount/columnCount rồi đọc vùng đã cắt theo EXCEL_MAX_*.
   */
  async readUsedRange(
    driveId: string,
    itemId: string,
    worksheetName: string,
    options?: { maxRows?: number; maxCols?: number },
  ): Promise<ExcelRangeResult> {
    const maxRows =
      options?.maxRows ??
      parseInt(this.config.get<string>('EXCEL_MAX_ROWS') ?? '500', 10);
    const maxCols =
      options?.maxCols ??
      parseInt(this.config.get<string>('EXCEL_MAX_COLS') ?? '50', 10);
    const client = this.graph.getClient();
    const sheet = encodeURIComponent(worksheetName);
    const usedPath = `${this.basePath(
      driveId,
      itemId,
    )}/worksheets/${sheet}/usedRange`;

    let boundedAddress: string;
    let truncated = false;

    try {
      const meta = (await client
        .api(usedPath)
        .select('address,rowCount,columnCount')
        .get()) as {
        address?: string;
        rowCount?: number;
        columnCount?: number;
      };
      const addr = meta.address;
      if (!addr) {
        boundedAddress = `A1:${colLettersFromIndex(
          maxCols,
        )}${maxRows}`;
        truncated = true;
      } else {
        const capped = capRangeFromUsedAddress(
          addr,
          maxRows,
          maxCols,
        );
        boundedAddress = capped.address;
        truncated = capped.truncated;
      }
    } catch {
      boundedAddress = `A1:${colLettersFromIndex(maxCols)}${maxRows}`;
      truncated = true;
    }

    const result = await this.readRange(
      driveId,
      itemId,
      worksheetName,
      boundedAddress,
    );
    return {
      ...result,
      truncated,
    };
  }

  /**
   * Đọc một vùng A1-notation (ví dụ `A1:H50`).
   */
  async readRange(
    driveId: string,
    itemId: string,
    worksheetName: string,
    address: string,
  ): Promise<ExcelRangeResult> {
    const client = this.graph.getClient();
    const sheet = encodeURIComponent(worksheetName);
    const safeAddress = address.replace(/'/g, "''");
    const path = `${this.basePath(
      driveId,
      itemId,
    )}/worksheets/${sheet}/range(address='${safeAddress}')`;
    const range = await client.api(path).get();
    const values = (range.values ?? []) as (string | number | boolean)[][];
    return {
      worksheetName,
      address: range.address,
      rowCount: values.length,
      columnCount: values[0]?.length ?? 0,
      values,
    };
  }

  /**
   * Đổi link chia sẻ SharePoint/OneDrive → driveId + itemId (Microsoft Graph /shares).
   * @see https://learn.microsoft.com/en-us/graph/api/shares-get
   */
  async resolveSharingUrl(sharingUrl: string): Promise<{
    driveId: string;
    itemId: string;
    name: string;
    webUrl?: string;
  }> {
    const normalized = normalizeSharingUrl(sharingUrl);
    if (!normalized.startsWith('http')) {
      throw new Error('URL không hợp lệ (cần bắt đầu bằng https://)');
    }
    const client = this.graph.getClient();
    const candidates = buildShareIdCandidates(normalized);
    let lastErr: unknown;
    let driveItem: Record<string, unknown> | undefined;
    for (const shareId of candidates) {
      for (const path of sharePathsToTry(shareId)) {
        try {
          driveItem = (await client.api(path).get()) as Record<string, unknown>;
          break;
        } catch (e) {
          lastErr = e;
        }
      }
      if (driveItem) break;
    }
    if (!driveItem) {
      throw lastErr instanceof Error
        ? lastErr
        : new Error(String(lastErr ?? 'Graph /shares thất bại'));
    }
    const parentRef = driveItem.parentReference as
      | { driveId?: string }
      | undefined;
    const driveId = parentRef?.driveId;
    const itemId = driveItem.id as string | undefined;
    if (!driveId || !itemId) {
      throw new Error('Graph không trả về driveId/itemId cho link này');
    }
    return {
      driveId,
      itemId,
      name: (driveItem.name as string) ?? 'workbook',
      webUrl: driveItem.webUrl as string | undefined,
    };
  }

  /** driveId / itemId mặc định từ biến môi trường (file Excel trong Teams). */
  getDefaultDriveAndItem(): { driveId: string; itemId: string } {
    const driveId = this.config.get<string>('EXCEL_DRIVE_ID');
    const itemId = this.config.get<string>('EXCEL_ITEM_ID');
    if (!driveId || !itemId) {
      throw new Error(
        'Thiếu EXCEL_DRIVE_ID hoặc EXCEL_ITEM_ID. Lấy từ Microsoft Graph Explorer hoặc API liệt kê file trong thư mục team.',
      );
    }
    return { driveId, itemId };
  }
}

/**
 * Graph: bỏ dấu / cuối (trước query), thử decode URI nếu có ký tự %.
 * @see https://learn.microsoft.com/en-us/graph/api/shares-get
 */
function normalizeSharingUrl(raw: string): string {
  let u = raw.trim();
  if (u.endsWith('/')) {
    u = u.slice(0, -1);
  }
  try {
    const once = decodeURIComponent(u);
    if (once !== u && once.startsWith('http')) {
      return once.endsWith('/') ? once.slice(0, -1) : once;
    }
  } catch {
    /* giữ nguyên */
  }
  return u;
}

/** Base64URL (không padding) — Graph dùng cho share token. */
function toBase64UrlUtf8(s: string): string {
  return Buffer.from(s, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Graph: token chuẩn là `u!` + base64url(URL) — **u! nối sau** khi đã encode URL,
 * không phải base64("u!" + URL). Một số link chỉ cần base64url(URL).
 * @see https://learn.microsoft.com/en-us/graph/api/shares-get
 */
function buildShareIdCandidates(normalizedUrl: string): string[] {
  const u = normalizedUrl;
  const decoded = tryDecodeUrlAgain(u);
  const bases = decoded && decoded !== u ? [u, decoded] : [u];
  const out: string[] = [];
  const push = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const url of bases) {
    const b64 = toBase64UrlUtf8(url);
    push(`u!${b64}`);
    push(b64);
    push(toBase64UrlUtf8(`u!${url}`));
  }
  return out;
}

/**
 * Không dùng encodeURIComponent cho shareId: ký tự `!` thành %21 → Graph báo malformed.
 * Chỉ thử encodeURIComponent như phương án cuối.
 */
function sharePathsToTry(shareId: string): string[] {
  const plain = `/shares/${shareId}/driveItem`;
  const encoded = `/shares/${encodeURIComponent(shareId)}/driveItem`;
  return plain === encoded ? [plain] : [plain, encoded];
}

function tryDecodeUrlAgain(u: string): string | null {
  try {
    const d = decodeURIComponent(u);
    return d !== u && d.startsWith('http') ? d : null;
  } catch {
    return null;
  }
}

/** Cột 1-based → chữ (1→A, 27→AA). */
function colLettersFromIndex(col1Based: number): string {
  if (col1Based < 1) return 'A';
  let n = col1Based;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function lettersToCol1Based(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n;
}

function parseA1Cell(ref: string): { row: number; col: number } | null {
  const m = ref.trim().match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  return {
    col: lettersToCol1Based(m[1].toUpperCase()),
    row: parseInt(m[2], 10),
  };
}

function stripSheetFromAddress(addr: string): string {
  const parts = addr.split('!');
  return parts.length > 1 ? parts[parts.length - 1]!.trim() : addr.trim();
}

/**
 * Cắt địa chỉ usedRange (A1:ZZ999) theo max hàng/cột.
 */
function capRangeFromUsedAddress(
  fullAddress: string,
  maxRows: number,
  maxCols: number,
): { address: string; truncated: boolean } {
  const inner = stripSheetFromAddress(fullAddress);
  const colon = inner.indexOf(':');
  if (colon === -1) {
    const c = parseA1Cell(inner);
    if (!c) {
      return {
        address: `A1:${colLettersFromIndex(maxCols)}${maxRows}`,
        truncated: true,
      };
    }
    return { address: inner, truncated: false };
  }
  const start = inner.slice(0, colon);
  const end = inner.slice(colon + 1);
  const s = parseA1Cell(start);
  const e = parseA1Cell(end);
  if (!s || !e) {
    return {
      address: `A1:${colLettersFromIndex(maxCols)}${maxRows}`,
      truncated: true,
    };
  }
  const spanRows = e.row - s.row + 1;
  const spanCols = e.col - s.col + 1;
  const newEndRow = Math.min(e.row, s.row + maxRows - 1);
  const newEndCol = Math.min(e.col, s.col + maxCols - 1);
  const truncated = spanRows > maxRows || spanCols > maxCols;
  return {
    address: `${start}:${colLettersFromIndex(newEndCol)}${newEndRow}`,
    truncated,
  };
}
