import { ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Select } from 'antd';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { getJson } from './api';
import './App.css';

type QueuePreviewItem = {
  jobType: 'daily-summary' | 'task-milestone';
  queueName: string;
  jobId: string;
  jobName: string;
  scopeId: string | null;
  scopeName: string;
  status: 'waiting' | 'active' | 'delayed' | 'failed' | 'completed';
  nextRunAt: string | null;
  etaSeconds: number | null;
  attemptsMade: number;
  attemptsMax: number | null;
  schedule: string | null;
  failedReason: string | null;
};

type QueuePreviewRes = {
  now: string;
  counts: {
    dailySummary: Record<string, number>;
    taskMilestone: Record<string, number>;
  };
  items: QueuePreviewItem[];
};

type DailySummaryHistoryItem = {
  date: string;
  counts: {
    pending: number;
    inprogress: number;
    testing: number;
    closed: number;
  };
  total: number;
};

type DailySummaryHistoryRes = {
  projectId: string;
  days: number;
  latestDate: string | null;
  items: DailySummaryHistoryItem[];
};

export default function JobsDashboardPage() {
  const [selectedDate, setSelectedDate] = useState<string>('');
  const {
    data: queuePreview,
    isFetching: queuePreviewLoading,
    refetch: refetchQueuePreview,
  } = useQuery({
    queryKey: ['ops', 'jobs', 'queue-preview'],
    queryFn: () => getJson<QueuePreviewRes>('/ops/jobs/queue-preview'),
    refetchInterval: 15_000,
    staleTime: 10_000, // 10 seconds
  });

  const projectOptions = (queuePreview?.items ?? [])
    .filter((x) => x.jobType === 'daily-summary' && Boolean(x.scopeId))
    .map((x) => ({ value: x.scopeId as string, label: x.scopeName }));
  const selectedProjectId = projectOptions[0]?.value;
  const selectedProjectName = projectOptions[0]?.label ?? '';

  const {
    data: dailySummaryHistory,
    isFetching: dailySummaryLoading,
  } = useQuery({
    queryKey: ['ops', 'daily-summary-history', selectedProjectId],
    queryFn: () =>
      getJson<DailySummaryHistoryRes>(
        `/ops/daily-summary/history?projectId=${encodeURIComponent(selectedProjectId)}&days=7`,
      ),
    enabled: Boolean(selectedProjectId),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  const historyItems = dailySummaryHistory?.items ?? [];
  useEffect(() => {
    if (!historyItems.length) {
      setSelectedDate('');
      return;
    }
    if (selectedDate && historyItems.some((x) => x.date === selectedDate)) return;
    setSelectedDate(dailySummaryHistory?.latestDate ?? historyItems[historyItems.length - 1]?.date ?? '');
  }, [historyItems, dailySummaryHistory?.latestDate, selectedDate]);
  const selectedSnapshot =
    historyItems.find((x) => x.date === selectedDate) ?? historyItems[historyItems.length - 1];
  const pieData = selectedSnapshot
    ? [
        { name: 'Pending', value: selectedSnapshot.counts.pending, color: '#64748b' },
        { name: 'In Progress', value: selectedSnapshot.counts.inprogress, color: '#dc2626' },
        { name: 'Testing', value: selectedSnapshot.counts.testing, color: '#f59e0b' },
        { name: 'Closed', value: selectedSnapshot.counts.closed, color: '#16a34a' },
      ]
    : [];
  const timelineItems = historyItems.slice().reverse();
  const previousByDate = new Map<string, DailySummaryHistoryItem>();
  for (let i = 1; i < historyItems.length; i++) {
    previousByDate.set(historyItems[i].date, historyItems[i - 1]);
  }

  return (
    <div className="app">
      <h1>Jobs Dashboard</h1>
      <p className="sub">Theo dõi jobs scheduled/pending theo MVP hiện tại.</p>
      <section className="card">
        <h2>Ticket distribution (7-day snapshots)</h2>
        {selectedSnapshot && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, minmax(120px, 1fr))',
              gap: 10,
              marginBottom: 12,
            }}
          >
            <KpiCard label="Total" value={selectedSnapshot.total} color="#0f172a" />
            <KpiCard label="Pending" value={selectedSnapshot.counts.pending} color="#64748b" />
            <KpiCard label="In Progress" value={selectedSnapshot.counts.inprogress} color="#dc2626" />
            <KpiCard label="Testing" value={selectedSnapshot.counts.testing} color="#f59e0b" />
            <KpiCard label="Closed" value={selectedSnapshot.counts.closed} color="#16a34a" />
          </div>
        )}
        <div className="row" style={{ marginTop: 0 }}>
          <span className="meta" style={{ marginTop: 0 }}>
            Project: <strong>{selectedProjectName || '-'}</strong>
          </span>
          <span className="meta" style={{ marginTop: 0 }}>
            {dailySummaryLoading ? 'Đang tải snapshot...' : `Chọn ngày snapshot`}
          </span>
          <Select
            value={selectedDate || undefined}
            style={{ minWidth: 180 }}
            options={historyItems
              .slice()
              .reverse()
              .map((x) => ({ value: x.date, label: x.date }))}
            onChange={(v) => setSelectedDate(String(v))}
            disabled={!historyItems.length}
          />
        </div>
        {!selectedSnapshot ? (
          <p className="meta">Chưa có dữ liệu snapshot 7 ngày gần nhất cho project này.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 420px) 1fr', gap: 16, alignItems: 'center' }}>
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={95}
                    dataKey="value"
                    nameKey="name"
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => `${Number(value ?? 0)}`} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div>
              <p className="meta" style={{ marginTop: 0 }}>
                Snapshot ngày <strong>{selectedSnapshot.date}</strong> · Total: <strong>{selectedSnapshot.total}</strong>
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Count</th>
                    <th>%</th>
                  </tr>
                </thead>
                <tbody>
                  {pieData.map((d) => {
                    const pct = selectedSnapshot.total > 0 ? ((d.value / selectedSnapshot.total) * 100).toFixed(1) : '0.0';
                    return (
                      <tr key={d.name}>
                        <td>
                          <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 999, backgroundColor: d.color, marginRight: 8 }} />
                          {d.name}
                        </td>
                        <td>{d.value}</td>
                        <td>{pct}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Timeline 7 ngày (snapshot)</h2>
        <div className="table-wrap" style={{ marginTop: '0.5rem' }}>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Total</th>
                <th>Pending</th>
                <th>In Progress</th>
                <th>Testing</th>
                <th>Closed</th>
                <th>Delta vs prev</th>
              </tr>
            </thead>
            <tbody>
              {timelineItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="meta">
                    Chưa có dữ liệu timeline.
                  </td>
                </tr>
              ) : (
                timelineItems.map((x) => {
                  const prev = previousByDate.get(x.date);
                  const delta = prev ? x.total - prev.total : 0;
                  const deltaText = delta > 0 ? `+${delta}` : `${delta}`;
                  return (
                    <tr key={x.date}>
                      <td>{x.date}</td>
                      <td>{x.total}</td>
                      <td>{x.counts.pending}</td>
                      <td>{x.counts.inprogress}</td>
                      <td>{x.counts.testing}</td>
                      <td>{x.counts.closed}</td>
                      <td>{prev ? deltaText : '-'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="row" style={{ marginTop: 0 }}>
          <Button
            type="default"
            icon={<ReloadOutlined />}
            loading={queuePreviewLoading}
            onClick={() => void refetchQueuePreview()}
          >
            Làm mới queue
          </Button>
          <a href="/">Về màn hình chính</a>
          <span className="meta" style={{ marginTop: 0 }}>
            {queuePreview?.now
              ? `Thời điểm server: ${new Date(queuePreview.now).toLocaleString()}`
              : 'Đang tải dữ liệu queue...'}
          </span>
        </div>
        <p className="meta" style={{ marginTop: '0.65rem' }}>
          Bảng dưới hiển thị hàng đợi xử lý nền (tự động + chạy tay). Trạng thái dễ hiểu:
          {' '}
          <strong>Đang chờ</strong>, <strong>Đang chạy</strong>, <strong>Đã lên lịch</strong>, <strong>Lỗi</strong>, <strong>Hoàn tất</strong>.
        </p>
        <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
          <table>
            <thead>
              <tr>
                <th>Công việc</th>
                <th>Phạm vi</th>
                <th>Trạng thái</th>
                <th>Lần chạy kế tiếp</th>
                <th>Còn bao lâu</th>
                <th>Số lần thử</th>
                <th>Lịch tự động</th>
                <th>Chi tiết lỗi</th>
              </tr>
            </thead>
            <tbody>
              {(queuePreview?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="meta">
                    Chưa có công việc nào trong hàng đợi.
                  </td>
                </tr>
              ) : (
                (queuePreview?.items ?? []).map((item) => (
                  <tr key={`${item.jobType}:${item.jobId}`}>
                    <td>{humanizeJobType(item.jobType)}</td>
                    <td>{humanizeScope(item.scopeName, item.jobName)}</td>
                    <td>{humanizeJobStatus(item.status)}</td>
                    <td>{item.nextRunAt ? new Date(item.nextRunAt).toLocaleString() : '-'}</td>
                    <td>{item.etaSeconds != null ? formatEtaHuman(item.etaSeconds) : '-'}</td>
                    <td>{item.attemptsMade}/{item.attemptsMax ?? '-'}</td>
                    <td>{humanizeSchedule(item.schedule)}</td>
                    <td>{item.failedReason || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function KpiCard(props: { label: string; value: number; color: string }) {
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderRadius: 10,
        padding: '10px 12px',
        background: 'var(--surface)',
      }}
    >
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{props.label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color: props.color, lineHeight: 1.2 }}>
        {props.value}
      </div>
    </div>
  );
}

function formatEta(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return `${m}m ${r}s`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}h ${rm}m`;
}

function formatEtaHuman(seconds: number): string {
  const raw = formatEta(seconds);
  return raw.replace('h', ' giờ ').replace('m', ' phút ').replace('s', ' giây').trim();
}

function humanizeJobType(jobType: QueuePreviewItem['jobType']): string {
  if (jobType === 'daily-summary') return 'Tổng hợp Daily Summary';
  if (jobType === 'task-milestone') return 'Theo dõi milestone task';
  return jobType;
}

function humanizeScope(scopeName: string, jobName: string): string {
  if (scopeName === 'repeat-schedule') return 'Lịch tự động';
  if (scopeName === '-' || !scopeName.trim()) {
    if (jobName === 'daily-summary.run-all') return 'Tất cả dự án bật daily summary';
    if (jobName === 'task-milestone.run') return 'Tất cả màn hình đang theo dõi';
    return 'Toàn hệ thống';
  }
  return scopeName;
}

function humanizeJobStatus(status: QueuePreviewItem['status']): string {
  if (status === 'waiting') return 'Đang chờ';
  if (status === 'active') return 'Đang chạy';
  if (status === 'delayed') return 'Đã lên lịch';
  if (status === 'failed') return 'Lỗi';
  if (status === 'completed') return 'Hoàn tất';
  return status;
}

function humanizeSchedule(raw: string | null): string {
  if (!raw) return '-';
  if (/\bEvery\b|\bDaily at\b|\bCustom\b/.test(raw)) {
    return raw
      .replace(/^Every (\d+) seconds?/, 'Mỗi $1 giây')
      .replace(/^Every (\d+) minutes?/, 'Mỗi $1 phút')
      .replace(/^Daily at ([^ ]+)(.*)$/, 'Mỗi ngày lúc $1$2')
      .replace(/^Custom/, 'Tùy chỉnh');
  }
  const withTz = raw.match(/^(.+)\s+\(([^)]+)\)$/);
  if (withTz) {
    const expr = withTz[1].trim();
    const zone = withTz[2].trim();
    if (expr === '0 0 17 * * *') {
      return `Mỗi ngày lúc 17:00 (${zone})`;
    }
    return `Lịch tùy chỉnh (${zone})`;
  }
  const everySeconds = raw.match(/^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*\s+\*$/);
  if (everySeconds) {
    const n = Number(everySeconds[1]);
    return `Mỗi ${n} giây`;
  }
  const everyMinutes = raw.match(/^0\s+\*\/(\d+)\s+\*\s+\*\s+\*\s+\*$/);
  if (everyMinutes) {
    const n = Number(everyMinutes[1]);
    return `Mỗi ${n} phút`;
  }
  if (raw === '0 0 17 * * * (Asia/Ho_Chi_Minh)') {
    return 'Mỗi ngày lúc 17:00 (Asia/Ho_Chi_Minh)';
  }
  return `Lịch tùy chỉnh (${raw})`;
}
