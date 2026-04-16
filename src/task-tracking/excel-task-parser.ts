/** Hàng dữ liệu sau khi map cột (theo header dòng đầu). */
export type ParsedTaskRow = {
  screenName: string;
  taskKey: string;
  assigneeNickname: string;
  statusRaw: string;
};

function normCell(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Tìm chỉ số cột theo dòng header: ưu tiên khớp chính xác, sau đó contains.
 */
export function findColumnIndex(
  headerRow: (string | number | boolean)[],
  candidates: string[],
): number {
  const H = headerRow.map((c) => normKey(normCell(c)));
  for (const cand of candidates) {
    const c = normKey(cand);
    const i = H.findIndex((h) => h === c);
    if (i >= 0) return i;
  }
  for (const cand of candidates) {
    const c = normKey(cand);
    const i = H.findIndex((h) => Boolean(h) && (h.includes(c) || c.includes(h)));
    if (i >= 0) return i;
  }
  return -1;
}

export type ParseTaskGridResult = {
  rows: ParsedTaskRow[];
  assigneeColumnIndex: number;
  errors: string[];
};

/** Ưu tiên header RACI kiểu "Screen/ Task". */
const COL_SCREEN = [
  'screen/ task',
  'screen / task',
  'screen task',
  'screen name',
  'screen',
  'màn hình',
  'man hinh',
];
/** Vai trò / hạng mục dòng — ưu tiên cột Role (không dùng Module). */
const COL_TASK = ['role', 'vị trí', 'position', 'hạng mục', 'task'] as const;

/** Tránh contains('task') khớp nhầm header "Screen/ Task". */
function isScreenTaskHeaderOnly(h: string): boolean {
  return (
    h === 'screen/ task' ||
    h === 'screen / task' ||
    h === 'screen task' ||
    h === 'screen/task'
  );
}

/**
 * Tìm cột vai trò (Role, …), không trùng cột màn hình đã chọn (vd. Screen/ Task).
 */
function findTaskColumnIndex(
  headerRow: (string | number | boolean)[],
  screenColIdx: number,
): number {
  const H = headerRow.map((c) => normKey(normCell(c)));
  const blocked = new Set<number>();
  if (screenColIdx >= 0) blocked.add(screenColIdx);

  for (const cand of COL_TASK) {
    const c = normKey(cand);
    const i = H.findIndex((h, idx) => !blocked.has(idx) && h === c);
    if (i >= 0) return i;
  }
  for (const cand of COL_TASK) {
    const c = normKey(cand);
    const i = H.findIndex((h, idx) => {
      if (blocked.has(idx)) return false;
      if (!h) return false;
      if (!(h.includes(c) || c.includes(h))) return false;
      if (c === 'task' && isScreenTaskHeaderOnly(h)) return false;
      return true;
    });
    if (i >= 0) return i;
  }
  return -1;
}
/** Ưu tiên đúng cột Assignee (header tiếng Anh thường gặp). */
const COL_ASSIGNEE = [
  'assignee',
  'assignee nickname',
  'assignee name',
  'assignee id',
  'nickname',
  'nick name',
  'nick',
  'pic',
  'owner',
];
const COL_STATUS = ['status', 'trạng thái', 'state'];

/**
 * Dòng 0 = header. Các dòng sau = dữ liệu (bỏ dòng trống screen).
 */
export function parseTaskGrid(
  values: (string | number | boolean)[][],
): ParseTaskGridResult {
  const errors: string[] = [];
  if (!values.length) {
    errors.push('Sheet không có dữ liệu.');
    return { rows: [], assigneeColumnIndex: -1, errors };
  }
  const header = values[0] ?? [];
  const iScreen = findColumnIndex(header, COL_SCREEN);
  const iTask = findTaskColumnIndex(header, iScreen);
  const iAssignee = findColumnIndex(header, COL_ASSIGNEE);
  const iStatus = findColumnIndex(header, COL_STATUS);
  if (iScreen < 0) {
    errors.push(
      'Không tìm thấy cột màn hình (gợi ý: "Screen/ Task" hoặc "Screen Name").',
    );
  }
  if (iTask < 0) {
    errors.push(
      'Không tìm thấy cột vai trò (gợi ý: "Role", "Position", "Task").',
    );
  }
  if (iAssignee < 0) {
    errors.push(
      'Không tìm thấy cột Assignee (header nên có chữ "Assignee", ví dụ: Assignee, Assignee Nickname).',
    );
  }
  if (iStatus < 0) errors.push('Không tìm thấy cột Status.');
  if (errors.length) {
    return { rows: [], assigneeColumnIndex: iAssignee, errors };
  }

  const rows: ParsedTaskRow[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    const screenName = normCell(row[iScreen!]);
    const taskKey = normCell(row[iTask!]).toUpperCase() || `COL${iTask}`;
    const assigneeNickname = normCell(row[iAssignee!]);
    const statusRaw = normCell(row[iStatus!]);
    if (!screenName) continue;
    rows.push({
      screenName,
      taskKey,
      assigneeNickname,
      statusRaw,
    });
  }
  return { rows, assigneeColumnIndex: iAssignee!, errors: [] };
}

export function uniqueNicknames(rows: ParsedTaskRow[]): string[] {
  const set = new Set<string>();
  for (const row of rows) {
    const n = row.assigneeNickname.trim();
    if (n) set.add(n);
  }
  return [...set].sort();
}

export function isResolvedStatus(statusRaw: string): boolean {
  return normKey(statusRaw) === 'resolved';
}

export function groupRowsByScreen(
  rows: ParsedTaskRow[],
): Map<string, ParsedTaskRow[]> {
  const m = new Map<string, ParsedTaskRow[]>();
  for (const row of rows) {
    const list = m.get(row.screenName) ?? [];
    list.push(row);
    m.set(row.screenName, list);
  }
  return m;
}
