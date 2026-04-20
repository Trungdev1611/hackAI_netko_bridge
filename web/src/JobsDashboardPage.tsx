import { ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Select } from 'antd';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { getJson } from './api';
import './App.css';

type QueuePreviewItem = {
  jobType: 'daily-summary' | 'task-milestone';
  scopeId: string;
  scopeName: string;
  status: 'scheduled';
  nextRunAt: string;
  etaSeconds: number;
  schedule: string;
};

type QueuePreviewRes = {
  now: string;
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
    .filter((x) => x.jobType === 'daily-summary')
    .map((x) => ({ value: x.scopeId, label: x.scopeName }));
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
        <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
          <table>
            <thead>
              <tr>
                <th>Loại công việc</th>
                <th>Scope</th>
                <th>Status</th>
                <th>Next run at</th>
                <th>ETA</th>
                <th>Schedule</th>
              </tr>
            </thead>
            <tbody>
              {(queuePreview?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="meta">
                    Chưa có job pending/scheduled.
                  </td>
                </tr>
              ) : (
                (queuePreview?.items ?? []).map((item) => (
                  <tr key={`${item.jobType}:${item.scopeId}`}>
                    <td>{humanizeJobType(item.jobType)}</td>
                    <td>{item.scopeName}</td>
                    <td>{item.status}</td>
                    <td>{new Date(item.nextRunAt).toLocaleString()}</td>
                    <td>{formatEta(item.etaSeconds)}</td>
                    <td>{humanizeSchedule(item.schedule)}</td>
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

function humanizeJobType(jobType: QueuePreviewItem['jobType']): string {
  if (jobType === 'task-milestone') return 'MileStone';
  if (jobType === 'daily-summary') return 'Daily Summary';
  return jobType;
}

function humanizeSchedule(raw: string): string {
  if (!raw) return '-';
  if (/\bEvery\b|\bDaily at\b|\bCustom\b/.test(raw)) return raw;
  const withTz = raw.match(/^(.+)\s+\(([^)]+)\)$/);
  if (withTz) {
    const expr = withTz[1].trim();
    const zone = withTz[2].trim();
    if (expr === '0 0 17 * * *') {
      return `Daily at 17:00 ${zone} (${expr})`;
    }
    return `Custom ${zone} (${expr})`;
  }
  const everySeconds = raw.match(/^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*\s+\*$/);
  if (everySeconds) {
    const n = Number(everySeconds[1]);
    return `Every ${n} second${n > 1 ? 's' : ''} (${raw})`;
  }
  const everyMinutes = raw.match(/^0\s+\*\/(\d+)\s+\*\s+\*\s+\*\s+\*$/);
  if (everyMinutes) {
    const n = Number(everyMinutes[1]);
    return `Every ${n} minute${n > 1 ? 's' : ''} (${raw})`;
  }
  if (raw === '0 0 17 * * * (Asia/Ho_Chi_Minh)') {
    return 'Daily at 17:00 Asia/Ho_Chi_Minh (0 0 17 * * *)';
  }
  return `Custom (${raw})`;
}
