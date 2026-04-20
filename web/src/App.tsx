import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Select, Skeleton, Space, Steps, Switch, message } from 'antd';
import './App.css';
import { deleteJson, getJson, patchJson, postJson } from './api';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

type Status = { graphConfigured: boolean; hint: string };
type GraphAuthStatus = {
  configured: boolean;
  mode: 'client_secret' | 'device_code' | 'auth_code';
  needsWebLogin: boolean;
  account: string | null;
  hasDelegatedToken?: boolean;
  deviceLoginMessage?: string | null;
  deviceLoginUrl?: string | null;
  deviceLoginCode?: string | null;
};
type ResolveRes = {
  driveId: string;
  itemId: string;
  name: string;
  webUrl?: string;
};
type Worksheet = { id: string; name: string; position: number };
type UsedRange = {
  worksheetName: string;
  address?: string;
  rowCount: number;
  columnCount: number;
  values: (string | number | boolean)[][];
  truncated?: boolean;
};

type TeamsSendStatus = {
  graphConfigured: boolean;
  hasEnvDefaults: boolean;
  hint: string;
};

type TeamRow = { id: string; displayName: string; description?: string };
type ChannelRow = {
  id: string;
  displayName: string;
  description?: string;
  membershipType?: string;
};

type SendResult = { messageId: string; webUrl?: string };

type ScanAssigneesRes = {
  allNicknames: string[];
  missingNicknames: string[];
  parseErrors: string[];
};

type PostPreviewItem = {
  screenName: string;
  html: string;
  mentionEmails: string[];
  staffListLine: string;
  willCreate: boolean;
  skipReason: string | null;
};

type PreviewPublishRes = {
  previews: PostPreviewItem[];
  parseErrors: string[];
  missingNicknames: string[];
};

type PublishThreadsRes = {
  created: string[];
  skipped: string[];
  errors: { screenName: string; error: string }[];
};

type MessageToneTemplate = {
  key: string;
  label: string;
  description: string;
};

type MessageToneCatalog = {
  options: MessageToneTemplate[];
  defaultKey: string;
};

type TaskTrackRow = {
  screenName: string;
  messageId: string;
  channelId: string;
  teamId: string;
  resolvedTasks: string[];
  isFinalResolved: boolean;
};

type ProjectPreset = {
  id: string;
  name: string;
  tenantId: string;
  teamId: string;
  channelId: string;
  sharingUrl: string;
  githubRepo: string | null;
  gitlabProjectPath: string | null;
  reportRootMessageId: string | null;
  dailyReportEnabled: boolean;
};

const LAST_PROJECT_LS_KEY = 'hackai.last-project-id.v1';
const MESSAGE_TONE_LS_KEY = 'hackai.message-tone-key.v1';

function truncateMiddle(s: string, max = 72) {
  if (s.length <= max) return s;
  const head = Math.floor((max - 1) * 0.55);
  const tail = max - 1 - head;
  return `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [sharingUrl, setSharingUrl] = useState('');
  const [resolved, setResolved] = useState<ResolveRes | null>(null);
  const [worksheets, setWorksheets] = useState<Worksheet[]>([]);
  const [sheet, setSheet] = useState('');
  const [grid, setGrid] = useState<UsedRange | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teamsSend, setTeamsSend] = useState<TeamsSendStatus | null>(null);
  const [mentionEmails, setMentionEmails] = useState('');
  const [sendLoading, setSendLoading] = useState(false);
  const [sendResult, setSendResult] = useState<SendResult | null>(null);

  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [selectedChannelId, setSelectedChannelId] = useState('');

  const [scanHint, setScanHint] = useState<string | null>(null);
  const [sheetWizardOpen, setSheetWizardOpen] = useState(false);
  const [sheetWizardPhase, setSheetWizardPhase] = useState<'preview' | 'map'>(
    'preview',
  );
  const [sheetWizardScanning, setSheetWizardScanning] = useState(false);
  const [mapModalNicknames, setMapModalNicknames] = useState<string[]>([]);
  const [mapEmails, setMapEmails] = useState<Record<string, string>>({});
  const [mapSaveLoading, setMapSaveLoading] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [publishPreviewOpen, setPublishPreviewOpen] = useState(false);
  const [publishPreviews, setPublishPreviews] = useState<PostPreviewItem[]>([]);
  const [publishPreviewMissingWarn, setPublishPreviewMissingWarn] = useState<
    string[]
  >([]);

  const [publishLoading, setPublishLoading] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishThreadsRes | null>(
    null,
  );
  const [taskTracks, setTaskTracks] = useState<TaskTrackRow[]>([]);
  const [taskTracksLoading, setTaskTracksLoading] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projectSaveLoading, setProjectSaveLoading] = useState(false);
  const [messageToneKey, setMessageToneKey] = useState('energetic');
  const [projectEditId, setProjectEditId] = useState<string | null>(null);
  const [projectNameInput, setProjectNameInput] = useState('');
  const [projectTeamIdInput, setProjectTeamIdInput] = useState('');
  const [projectChannelIdInput, setProjectChannelIdInput] = useState('');
  const [projectSharingUrlInput, setProjectSharingUrlInput] = useState('');
  const [projectGithubRepoInput, setProjectGithubRepoInput] = useState('');
  const [projectGitlabPathInput, setProjectGitlabPathInput] = useState('');
  const [projectDailyReportEnabledInput, setProjectDailyReportEnabledInput] = useState(false);
  const [reportInitModalOpen, setReportInitModalOpen] = useState(false);
  const [reportInitProjectIdInput, setReportInitProjectIdInput] = useState('');
  const [reportInitLoading, setReportInitLoading] = useState(false);
  const [runDailySummaryLoading, setRunDailySummaryLoading] = useState(false);
  const [dailySummaryRunLockedByProjectId, setDailySummaryRunLockedByProjectId] =
    useState<Record<string, string>>({});
  const [pendingChannelId, setPendingChannelId] = useState<string | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomePhase, setWelcomePhase] = useState<'enter' | 'loading' | 'success'>(
    'enter',
  );
  const [welcomeAccount, setWelcomeAccount] = useState<string>('bạn');
  const prevTokenReadyRef = useRef(false);
  const welcomeFromMsLoginRef = useRef(false);
  const focusLoadingWelcomeRef = useRef(false);
  const previewAbortRef = useRef<AbortController | null>(null);
  const [excelLinkManualEntry, setExcelLinkManualEntry] = useState(false);
  const hydratedProjectRef = useRef(false);

  const channelReady = Boolean(selectedTeamId && selectedChannelId);
  const apiBase =
    import.meta.env.VITE_API_URL?.replace(/\/$/, '') ?? 'http://localhost:3000';
  const queryClient = useQueryClient();

  const {
    data: graphAuth,
    refetch: refetchGraphAuth,
    isFetching: graphAuthLoading,
  } = useQuery({
    queryKey: ['graph', 'auth-status'],
    queryFn: async () => getJson<GraphAuthStatus>('/graph/auth-status'),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const companyTokenReady = graphAuth
    ? graphAuth.mode === 'auth_code'
      ? !graphAuth.needsWebLogin
      : graphAuth.mode === 'device_code'
        ? Boolean(graphAuth.hasDelegatedToken)
        : true
    : false;

  const {
    data: teams = [],
    isLoading: teamsLoading,
    isError: teamsIsError,
    error: teamsQueryError,
    refetch: refetchTeams,
  } = useQuery({
    queryKey: ['graph', 'list-teams'],
    queryFn: async () => {
      const res = await getJson<{ value: TeamRow[] }>('/teams/list-teams');
      return res.value ?? [];
    },
    enabled: Boolean(status?.graphConfigured && companyTokenReady),
    staleTime: ONE_DAY_MS,
  });

  const {
    data: channels = [],
    isLoading: channelsLoading,
    isError: channelsIsError,
    error: channelsQueryError,
    refetch: refetchChannels,
  } = useQuery({
    queryKey: ['graph', 'teams', selectedTeamId, 'channels'],
    queryFn: async () => {
      const qs = new URLSearchParams({ teamId: selectedTeamId }).toString();
      const res = await getJson<{ value: ChannelRow[] }>(
        `/teams/list-channels?${qs}`,
      );
      const raw = res.value;
      return Array.isArray(raw) ? raw : [];
    },
    enabled: Boolean(
      status?.graphConfigured && companyTokenReady && selectedTeamId,
    ),
    staleTime: ONE_HOUR_MS,
    retry: false,
  });

  const {
    data: projectModalChannels = [],
    isFetching: projectModalChannelsLoading,
  } = useQuery({
    queryKey: ['graph', 'project-modal-channels', projectTeamIdInput],
    queryFn: async () => {
      const teamId = projectTeamIdInput.trim();
      const qs = new URLSearchParams({ teamId }).toString();
      const res = await getJson<{ value: ChannelRow[] }>(
        `/teams/list-channels?${qs}`,
      );
      return Array.isArray(res.value) ? res.value : [];
    },
    enabled: Boolean(
      projectModalOpen &&
        status?.graphConfigured &&
        companyTokenReady &&
        projectTeamIdInput.trim(),
    ),
    staleTime: ONE_HOUR_MS,
    retry: false,
  });

  const {
    data: projects = [],
    isLoading: projectsLoading,
    isError: projectsIsError,
    error: projectsQueryError,
  } = useQuery({
    queryKey: ['bridge-projects'],
    queryFn: () => getJson<ProjectPreset[]>('/bridge-projects'),
    enabled: Boolean(status?.graphConfigured),
    staleTime: 30_000,
  });

  const { data: messageToneCatalog } = useQuery({
    queryKey: ['task-tracking', 'templates'],
    queryFn: () => getJson<MessageToneCatalog>('/task-tracking/templates'),
    staleTime: ONE_DAY_MS,
  });

  useEffect(() => {
    if (pendingChannelId !== null) {
      setSelectedChannelId(pendingChannelId);
      setPendingChannelId(null);
      return;
    }
    setSelectedChannelId('');
  }, [selectedTeamId, pendingChannelId]);

  useEffect(() => {
    if (!selectedTeamId && teams.length === 1) {
      setSelectedTeamId(teams[0].id);
    }
  }, [teams, selectedTeamId]);

  useEffect(() => {
    if (!selectedChannelId && channels.length === 1) {
      setSelectedChannelId(channels[0].id);
    }
  }, [channels, selectedChannelId]);

  useEffect(() => {
    try {
      const last = localStorage.getItem(LAST_PROJECT_LS_KEY) ?? '';
      if (last) setSelectedProjectId(last);
      const tone = localStorage.getItem(MESSAGE_TONE_LS_KEY) ?? '';
      if (tone) setMessageToneKey(tone);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!messageToneCatalog?.options?.length) return;
    const allowed = new Set(messageToneCatalog.options.map((o) => o.key));
    if (allowed.has(messageToneKey)) return;
    setMessageToneKey(messageToneCatalog.defaultKey || 'energetic');
  }, [messageToneCatalog, messageToneKey]);

  useEffect(() => {
    if (!status?.graphConfigured) return;
    if (projectsLoading) return;
    if (!selectedProjectId) return;
    if (!projects.some((p) => p.id === selectedProjectId)) {
      setSelectedProjectId('');
      try {
        localStorage.removeItem(LAST_PROJECT_LS_KEY);
      } catch {
        /* ignore */
      }
      hydratedProjectRef.current = false;
    }
  }, [status?.graphConfigured, projects, projectsLoading, selectedProjectId]);

  useEffect(() => {
    if (selectedProjectId) {
      localStorage.setItem(LAST_PROJECT_LS_KEY, selectedProjectId);
    } else {
      localStorage.removeItem(LAST_PROJECT_LS_KEY);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    try {
      localStorage.setItem(MESSAGE_TONE_LS_KEY, messageToneKey);
    } catch {
      /* ignore */
    }
  }, [messageToneKey]);

  const applyProject = useCallback((p: ProjectPreset) => {
    setSelectedProjectId(p.id);
    setSharingUrl(p.sharingUrl ?? '');
    setPendingChannelId(p.channelId ?? '');
    setSelectedTeamId(p.teamId ?? '');
    if (!p.teamId) {
      setSelectedChannelId(p.channelId ?? '');
      setPendingChannelId(null);
    }
    setScanHint(`Đã áp dụng dự án: ${p.name}`);
  }, []);

  const openCreateProject = () => {
    setProjectEditId(null);
    setProjectNameInput('');
    setProjectTeamIdInput(selectedTeamId);
    setProjectChannelIdInput(selectedChannelId);
    setProjectSharingUrlInput(sharingUrl);
    setProjectGithubRepoInput('');
    setProjectGitlabPathInput('');
    setProjectDailyReportEnabledInput(false);
    setError(null);
    setProjectModalOpen(true);
  };

  const openEditProject = () => {
    const p = projects.find((x) => x.id === selectedProjectId);
    if (!p) return;
    setProjectEditId(p.id);
    setProjectNameInput(p.name);
    setProjectTeamIdInput(p.teamId);
    setProjectChannelIdInput(p.channelId);
    setProjectSharingUrlInput(p.sharingUrl);
    setProjectGithubRepoInput(p.githubRepo ?? '');
    setProjectGitlabPathInput(p.gitlabProjectPath ?? '');
    setProjectDailyReportEnabledInput(Boolean(p.dailyReportEnabled));
    setError(null);
    setProjectModalOpen(true);
  };

  const isValidGithubRepoInput = (v: string): boolean => {
    if (!v) return true;
    if (/^[^/\s]+\/[^/\s]+$/.test(v)) return true;
    try {
      const u = new URL(v);
      if (!u.hostname.toLowerCase().includes('github.com')) return false;
      const parts = u.pathname.split('/').filter(Boolean);
      return parts.length >= 2;
    } catch {
      return false;
    }
  };
  const isValidGitlabProjectInput = (v: string): boolean => {
    if (!v) return true;
    if (/^\d+$/.test(v)) return true;
    if (/^[^/\s]+\/[^/\s]+$/.test(v)) return true;
    try {
      const u = new URL(v);
      if (!u.hostname.toLowerCase().includes('gitlab')) return false;
      const parts = u.pathname.split('/').filter(Boolean);
      return parts.length >= 2;
    } catch {
      return false;
    }
  };


  const openReportInitModal = () => {
    const pid = selectedProjectId.trim();
    setReportInitProjectIdInput(pid);
    setReportInitModalOpen(true);
  };

  const initReportThread = async () => {
    const pid = reportInitProjectIdInput.trim();
    if (!pid) {
      setError('Nhập projectId để khởi tạo report thread.');
      return;
    }
    const selected = projects.find((x) => x.id === pid);
    if (selected?.reportRootMessageId) {
      setError('Project này đã có report thread. Chỉ khởi tạo 1 lần.');
      return;
    }
    setError(null);
    setReportInitLoading(true);
    try {
      const updated = await postJson<ProjectPreset>(
        `/bridge-projects/${pid}/init-report-thread`,
        {},
      );
      await queryClient.invalidateQueries({ queryKey: ['bridge-projects'] });
      if (selectedProjectId === updated.id) {
        applyProject(updated);
      }
      setScanHint(`Đã khởi tạo report thread cho dự án: ${updated.name}`);
      setReportInitModalOpen(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReportInitLoading(false);
    }
  };

  const runDailySummaryNow = async () => {
    const pid = selectedProjectId.trim();
    if (!pid) {
      setError('Chọn dự án trước khi tổng hợp báo cáo ngày.');
      return;
    }
    setRunDailySummaryLoading(true);
    setError(null);
    try {
      const res = await postJson<{
        ok: boolean;
        skipped?: boolean;
        reason?: string;
        reportDate?: string;
      }>(`/deploy-report/projects/${pid}/daily-summary/run-now`, {});
      const reason = (res.reason ?? '').trim().toLowerCase();
      const alreadySentToday =
        reason.includes('already sent for date') ||
        reason.includes('duplicate') ||
        reason.includes('đã gửi');
      if (res.skipped) {
        setScanHint(`Báo cáo ngày đã gửi hoặc bị bỏ qua: ${res.reason ?? 'unknown'}.`);
        if (alreadySentToday) {
          setDailySummaryRunLockedByProjectId((prev) => ({
            ...prev,
            [pid]: 'Báo cáo ngày cho dự án này đã chạy hôm nay. Vui lòng chờ ngày tiếp theo.',
          }));
        }
      } else {
        setScanHint(`Đã gửi báo cáo ngày thành công${res.reportDate ? ` (${res.reportDate})` : ''}.`);
        setDailySummaryRunLockedByProjectId((prev) => ({
          ...prev,
          [pid]: `Đã chạy báo cáo ngày${res.reportDate ? ` (${res.reportDate})` : ' hôm nay'}.`,
        }));
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunDailySummaryLoading(false);
    }
  };

  useEffect(() => {
    setExcelLinkManualEntry(false);
  }, [selectedProjectId]);

  const q = useCallback(
    (params: Record<string, string>) => {
      if (!resolved) return '';
      const sp = new URLSearchParams({
        ...params,
        driveId: resolved.driveId,
        itemId: resolved.itemId,
      });
      return `?${sp.toString()}`;
    },
    [resolved],
  );

  useEffect(() => {
    const load = async () => {
      let excel: Status | null = null;
      let teamsStatus: TeamsSendStatus | null = null;
      try {
        excel = await getJson<Status>('/excel/status');
      } catch {
        /* ignore */
      }
      try {
        teamsStatus = await getJson<TeamsSendStatus>('/teams/send-status');
      } catch {
        /* ignore */
      }
      const graphOk =
        Boolean(excel?.graphConfigured) || Boolean(teamsStatus?.graphConfigured);
      if (excel) {
        setStatus({
          graphConfigured: graphOk,
          hint: '',
        });
      } else if (teamsStatus) {
        setStatus({
          graphConfigured: graphOk,
          hint: '',
        });
      } else {
        setStatus({
          graphConfigured: false,
          hint: ''
            // 'Không kết nối được API (backend đã chạy? CORS / VITE_API_URL).',
        });
      }
      if (teamsStatus) setTeamsSend(teamsStatus);
      else
        setTeamsSend({
          graphConfigured: graphOk,
          hasEnvDefaults: false,
          hint: 'Không gọi được /teams/send-status',
        });
    };
    void load();
  }, []);

  const runWelcomeFlow = useCallback(async (isCancelled: () => boolean) => {
    const startedAt = Date.now();
    const gRes = await refetchGraphAuth();
    if (isCancelled()) return;
    if (focusLoadingWelcomeRef.current) {
      const hasToken = gRes.data
        ? gRes.data.mode === 'auth_code'
          ? !gRes.data.needsWebLogin
          : gRes.data.mode === 'device_code'
            ? Boolean(gRes.data.hasDelegatedToken)
            : true
        : false;
      if (!hasToken) {
        setWelcomeOpen(false);
        focusLoadingWelcomeRef.current = false;
        return;
      }
      focusLoadingWelcomeRef.current = false;
    }
    if (gRes.data?.account) setWelcomeAccount(gRes.data.account);
    await refetchTeams();
    if (isCancelled()) return;
    const minLoadingMs = 2300;
    const elapsed = Date.now() - startedAt;
    if (elapsed < minLoadingMs) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, minLoadingMs - elapsed);
      });
    }
    if (isCancelled()) return;
    setWelcomePhase('success');
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 900);
    });
    if (isCancelled()) return;
    setWelcomeOpen(false);
  }, [refetchGraphAuth, refetchTeams]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const msLogin = sp.get('msLogin');
    const msg = sp.get('message');
    if (!msLogin) return;
    if (msLogin === 'ok') {
      setScanHint('Đăng nhập Microsoft thành công. Có thể gửi Teams.');
      welcomeFromMsLoginRef.current = true;
      setWelcomeAccount(graphAuth?.account ?? 'bạn');
      setWelcomeOpen(true);
      setWelcomePhase('loading');
      let cancelled = false;
      void runWelcomeFlow(() => cancelled);
      sp.delete('msLogin');
      sp.delete('message');
      const qs = sp.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${qs ? `?${qs}` : ''}`,
      );
      return () => {
        cancelled = true;
      };
    }
    setError(`Đăng nhập Microsoft thất bại: ${msg ?? 'unknown error'}`);
    sp.delete('msLogin');
    sp.delete('message');
    const qs = sp.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${qs ? `?${qs}` : ''}`,
    );
  }, [graphAuth?.account, runWelcomeFlow]);

  useEffect(() => {
    const prevReady = prevTokenReadyRef.current;
    prevTokenReadyRef.current = companyTokenReady;
    if (prevReady || !companyTokenReady) return;
    if (welcomeFromMsLoginRef.current) {
      welcomeFromMsLoginRef.current = false;
      return;
    }

    let cancelled = false;
    setWelcomeAccount(graphAuth?.account ?? 'bạn');
    setWelcomeOpen(true);
    setWelcomePhase('loading');
    void runWelcomeFlow(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [companyTokenReady, graphAuth?.account, runWelcomeFlow]);

  useEffect(() => {
    const onFocus = () => {
      if (companyTokenReady || welcomeOpen) return;
      focusLoadingWelcomeRef.current = true;
      setWelcomeAccount(graphAuth?.account ?? 'bạn');
      setWelcomeOpen(true);
      setWelcomePhase('loading');
      let cancelled = false;
      void runWelcomeFlow(() => cancelled);
      setTimeout(() => {
        if (!cancelled && focusLoadingWelcomeRef.current) {
          setWelcomeOpen(false);
          focusLoadingWelcomeRef.current = false;
        }
      }, 2500);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [companyTokenReady, welcomeOpen, graphAuth?.account, runWelcomeFlow]);

  const resolveLink = useCallback(
    async (
      sharingUrlOverride?: string,
      channelCtx?: { teamId: string; channelId: string },
    ) => {
      const teamId = (channelCtx?.teamId ?? selectedTeamId).trim();
      const channelId = (channelCtx?.channelId ?? selectedChannelId).trim();
      if (!teamId || !channelId) {
        setError('Chọn team và channel đích trước khi mở file Excel.');
        return;
      }
      setError(null);
      setResolved(null);
      setWorksheets([]);
      setSheet('');
      setGrid(null);
      const url =
        sharingUrlOverride !== undefined
          ? sharingUrlOverride.trim()
          : sharingUrl.trim();
      if (!url) {
        setError('Dán link file Excel (SharePoint / Teams).');
        return;
      }
      setLoading(true);
      try {
        const r = await postJson<ResolveRes>('/excel/resolve', {
          sharingUrl: url,
        });
        setResolved(r);
        const qs = new URLSearchParams({
          driveId: r.driveId,
          itemId: r.itemId,
        }).toString();
        const ws = await getJson<Worksheet[]>(`/excel/worksheets?${qs}`);
        setWorksheets(ws);
        if (ws.length) setSheet(ws[0].name);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [selectedTeamId, selectedChannelId, sharingUrl],
  );

  const saveProject = async () => {
    const name = projectNameInput.trim();
    if (!name) {
      setError('Tên dự án không được để trống.');
      return;
    }
    const teamId = projectTeamIdInput.trim();
    const channelId = projectChannelIdInput.trim();
    if (!teamId || !channelId) {
      setError('Team và channel là bắt buộc khi lưu dự án.');
      return;
    }
    const sharingUrlTrim = projectSharingUrlInput.trim();
    const githubRepoTrim = projectGithubRepoInput.trim();
    const gitlabPathTrim = projectGitlabPathInput.trim();
    if (!isValidGithubRepoInput(githubRepoTrim)) {
      setError('GitHub repo không hợp lệ. Nhập owner/repo hoặc link github.com/org/repo.');
      return;
    }
    if (!isValidGitlabProjectInput(gitlabPathTrim)) {
      setError('GitLab project không hợp lệ. Nhập group/project, project ID hoặc link gitlab.com/group/project.');
      return;
    }
    setProjectSaveLoading(true);
    setError(null);
    try {
      let saved: ProjectPreset;
      if (projectEditId) {
        saved = await patchJson<ProjectPreset>(
          `/bridge-projects/${projectEditId}`,
          {
            name,
            teamId,
            channelId,
            sharingUrl: sharingUrlTrim,
            githubRepo: githubRepoTrim,
            gitlabProjectPath: gitlabPathTrim,
            dailyReportEnabled: projectDailyReportEnabledInput,
          },
        );
      } else {
        saved = await postJson<ProjectPreset>('/bridge-projects', {
          name,
          teamId,
          channelId,
          sharingUrl: sharingUrlTrim,
          githubRepo: githubRepoTrim,
          gitlabProjectPath: gitlabPathTrim,
          dailyReportEnabled: projectDailyReportEnabledInput,
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['bridge-projects'] });
      applyProject(saved);
      setExcelLinkManualEntry(false);
      const canJump =
        Boolean(saved.teamId?.trim()) &&
        Boolean(saved.channelId?.trim()) &&
        Boolean(saved.sharingUrl?.trim()) &&
        companyTokenReady;
      if (canJump) {
        await resolveLink(saved.sharingUrl, {
          teamId: saved.teamId,
          channelId: saved.channelId,
        });
      }
      setProjectModalOpen(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProjectSaveLoading(false);
    }
  };

  const projectNameError = projectNameInput.trim()
    ? null
    : 'Tên dự án là bắt buộc.';
  const projectTeamError = projectTeamIdInput.trim()
    ? null
    : 'Team là bắt buộc.';
  const projectChannelError = projectChannelIdInput.trim()
    ? null
    : 'Channel là bắt buộc.';
  const projectGithubError = isValidGithubRepoInput(projectGithubRepoInput.trim())
    ? null
    : 'GitHub repo không hợp lệ. Nhập owner/repo hoặc link github.com/org/repo.';
  const projectGitlabError = isValidGitlabProjectInput(projectGitlabPathInput.trim())
    ? null
    : 'GitLab project không hợp lệ. Nhập group/project, project ID hoặc link gitlab.com/group/project.';
  const isProjectFormValid =
    !projectNameError &&
    !projectTeamError &&
    !projectChannelError &&
    !projectGithubError &&
    !projectGitlabError;
  const dailySummaryLockedHint =
    projectEditId ? dailySummaryRunLockedByProjectId[projectEditId] : null;

  const removeCurrentProject = async () => {
    const pid = selectedProjectId;
    if (!pid) return;
    setError(null);
    try {
      await deleteJson<{ ok: true }>(`/bridge-projects/${pid}`);
      await queryClient.invalidateQueries({ queryKey: ['bridge-projects'] });
      setSelectedProjectId('');
      hydratedProjectRef.current = false;
      setScanHint('Đã xóa dự án.');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    if (hydratedProjectRef.current) return;
    if (!projects.length || !selectedProjectId) return;
    const p = projects.find((x) => x.id === selectedProjectId);
    if (!p) return;
    hydratedProjectRef.current = true;
    applyProject(p);
    const canJump =
      Boolean(p.teamId?.trim()) &&
      Boolean(p.channelId?.trim()) &&
      Boolean(p.sharingUrl?.trim()) &&
      companyTokenReady;
    if (canJump) {
      void resolveLink(p.sharingUrl, {
        teamId: p.teamId,
        channelId: p.channelId,
      });
    }
  }, [projects, selectedProjectId, applyProject, companyTokenReady, resolveLink]);

  const loadSheet = async () => {
    if (!channelReady) return;
    if (!resolved || !sheet) return;
    setError(null);
    setGrid(null);
    setLoading(true);
    try {
      const data = await getJson<UsedRange>(
        `/excel/used-range${q({ worksheet: sheet })}`,
      );
      const validation = await postJson<ScanAssigneesRes>(
        '/task-tracking/scan-assignees',
        {
          driveId: resolved.driveId,
          itemId: resolved.itemId,
          worksheetName: sheet,
        },
      );
      if (validation.parseErrors?.length) {
        const msg = `Sheet "${sheet}" thiếu cột bắt buộc: ${validation.parseErrors.join(
          ' ',
        )}`;
        setError(msg);
        message.error(msg);
        setActiveStep(2);
        setSheetWizardOpen(false);
        return;
      }
      setGrid(data);
      setSendResult(null);
      setScanHint(null);
      setPublishResult(null);
      setSheetWizardPhase('preview');
      setSheetWizardOpen(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const loadTaskTracks = async () => {
    setTaskTracksLoading(true);
    try {
      const rows = await getJson<TaskTrackRow[]>('/task-tracking');
      setTaskTracks(rows);
    } catch {
      setTaskTracks([]);
    } finally {
      setTaskTracksLoading(false);
    }
  };

  /** Quét cột Assignee sau khi user xác nhận dữ liệu trong wizard (hoặc từ nút quét lại). */
  const executeScanAndContinue = async () => {
    if (!channelReady || !resolved || !sheet) return;
    setError(null);
    setScanHint(null);
    setSheetWizardScanning(true);
    try {
      const res = await postJson<ScanAssigneesRes>(
        '/task-tracking/scan-assignees',
        {
          driveId: resolved.driveId,
          itemId: resolved.itemId,
          worksheetName: sheet,
        },
      );
      if (res.parseErrors?.length) {
        setError(res.parseErrors.join(' '));
        return;
      }
      if (res.missingNicknames.length) {
        setMapModalNicknames(res.missingNicknames);
        const init: Record<string, string> = {};
        for (const n of res.missingNicknames) init[n] = '';
        setMapEmails(init);
        setMapError(null);
        setSheetWizardPhase('map');
        setScanHint(
          `${res.missingNicknames.length} nickname chưa có trong DB — nhập email (có thể chỉ một phần, sẽ có cảnh báo).`,
        );
      } else {
        setSheetWizardOpen(false);
        setSheetWizardPhase('preview');
        setScanHint(
          `Đã quét ${res.allNicknames.length} nickname — tất cả đã map.`,
        );
        await fetchPublishPreview();
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSheetWizardScanning(false);
    }
  };

  const scanAssignees = () => {
    if (!channelReady || !resolved || !sheet || !grid?.values.length) {
      setError('Đọc vùng dữ liệu sheet trước.');
      return;
    }
    setSheetWizardPhase('preview');
    setSheetWizardOpen(true);
  };

  const commitMapEmails = async () => {
    const skipped = mapModalNicknames.filter(
      (n) => !(mapEmails[n] ?? '').trim(),
    );
    const mappings = mapModalNicknames
      .filter((n) => (mapEmails[n] ?? '').trim())
      .map((n) => ({ nickname: n, email: (mapEmails[n] ?? '').trim() }));
    if (mappings.length === 0) {
      setMapError(
        'Nhập ít nhất một email trước khi lưu (hoặc điền đủ để @mention đầy đủ).',
      );
      return;
    }

    const runUpsert = async () => {
      setMapSaveLoading(true);
      setMapError(null);
      try {
        const res = await postJson<{
          saved: number;
          errors: { nickname: string; error: string }[];
        }>('/nickname-map/bulk-upsert', { mappings });
        if (res.errors?.length) {
          setMapError(
            res.errors.map((x) => `${x.nickname}: ${x.error}`).join('; '),
          );
          return;
        }
        setSheetWizardOpen(false);
        setSheetWizardPhase('preview');
        if (skipped.length) {
          setScanHint(
            `Đã lưu ${res.saved} mapping. Các nickname chưa nhập email (${skipped.join(', ')}) sẽ không được @mention trên Teams — có thể thiếu người nhận hoặc lệch nội dung.`,
          );
        } else {
          setScanHint(`Đã lưu ${res.saved} mapping từ Graph.`);
        }
        await fetchPublishPreview();
      } catch (e: unknown) {
        setMapError(e instanceof Error ? e.message : String(e));
      } finally {
        setMapSaveLoading(false);
      }
    };

    if (skipped.length > 0) {
      Modal.confirm({
        title: 'Một số nickname chưa có email',
        content: (
          <div>
            <p>
              Các nickname sau sẽ không được @mention và có thể gây thiếu người
              nhận hoặc lệch nội dung bài đăng:
            </p>
            <p>
              <strong>{skipped.join(', ')}</strong>
            </p>
            <p>Bạn vẫn muốn lưu các email đã điền?</p>
          </div>
        ),
        okText: 'Lưu phần đã điền',
        cancelText: 'Quay lại sửa',
        onOk: () => runUpsert(),
      });
    } else {
      await runUpsert();
    }
  };

  const fetchPublishPreview = async (toneOverride?: string) => {
    if (!channelReady || !resolved || !sheet) return;

    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setError(null);
    setPreviewLoading(true);
    setPublishPreviews([]);
    try {
      const toneKey = toneOverride ?? messageToneKey;
      const res = await postJson<PreviewPublishRes>(
        '/task-tracking/preview-publish',
        {
          driveId: resolved.driveId,
          itemId: resolved.itemId,
          worksheetName: sheet,
          toneKey,
        },
        { signal: controller.signal },
      );
      if (previewAbortRef.current !== controller) return;
      if (res.parseErrors?.length) {
        setPublishPreviewMissingWarn([]);
        setError(res.parseErrors.join(' '));
        return;
      }
      setPublishPreviews(res.previews);
      setPublishPreviewMissingWarn(res.missingNicknames ?? []);
      setPublishPreviewOpen(true);
    } catch (e: unknown) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (previewAbortRef.current === controller) {
        setPreviewLoading(false);
        previewAbortRef.current = null;
      }
    }
  };

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
    };
  }, []);

  const confirmPublishThreads = async () => {
    if (!channelReady || !resolved || !sheet) return;
    setError(null);
    setPublishLoading(true);
    try {
      const res = await postJson<PublishThreadsRes>(
        '/task-tracking/publish-threads',
        {
          driveId: resolved.driveId,
          itemId: resolved.itemId,
          worksheetName: sheet,
          teamId: selectedTeamId,
          channelId: selectedChannelId,
          toneKey: messageToneKey,
        },
      );
      setPublishResult(res);
      setPublishPreviewOpen(false);
      setPublishPreviewMissingWarn([]);
      void loadTaskTracks();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPublishLoading(false);
    }
  };

  const canSendTeams =
    Boolean(status?.graphConfigured) &&
    Boolean(grid?.values.length) &&
    channelReady;

  const sendToTeams = async () => {
    if (!grid?.values.length || !canSendTeams) return;
    setError(null);
    setSendLoading(true);
    setSendResult(null);
    try {
      const html = buildPreviewHtml(grid);
      const emails = mentionEmails
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await postJson<SendResult>('/teams/channel-messages', {
        html,
        mentionEmails: emails.length ? emails : undefined,
        teamId: selectedTeamId,
        channelId: selectedChannelId,
      });
      setSendResult(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSendLoading(false);
    }
  };

  const teamsErrMsg = teamsIsError
    ? teamsQueryError instanceof Error
      ? teamsQueryError.message
      : String(teamsQueryError)
    : null;
  const [activeStep, setActiveStep] = useState(0);
  const flowStep = !channelReady
    ? 0
    : !resolved
      ? 1
      : !grid?.values.length
        ? 2
        : 3;
  useEffect(() => {
    setActiveStep((prev) => {
      if (flowStep < prev) return flowStep;
      if (flowStep > prev) return flowStep;
      return prev;
    });
  }, [flowStep]);

  const currentProjectPreset = projects.find((p) => p.id === selectedProjectId);
  const teamLabel =
    teams.find((t) => t.id === selectedTeamId)?.displayName ?? selectedTeamId;
  const channelLabel =
    channels.find((c) => c.id === selectedChannelId)?.displayName ??
    selectedChannelId;
  const projectPresetHasTeamChannel = Boolean(
    currentProjectPreset?.teamId?.trim() &&
      currentProjectPreset?.channelId?.trim(),
  );
  const hideTeamChannelPickers =
    Boolean(selectedProjectId) && projectPresetHasTeamChannel;
  const showTeamsPresetSummary = hideTeamChannelPickers;
  const showFullTeamChannelPickers =
    teams.length > 0 && !hideTeamChannelPickers;
  useEffect(() => {
    if (!hideTeamChannelPickers || channelReady || !currentProjectPreset) return;
    const presetTeamId = currentProjectPreset.teamId?.trim() ?? '';
    const presetChannelId = currentProjectPreset.channelId?.trim() ?? '';
    if (!presetTeamId || !presetChannelId) return;
    if (!selectedTeamId) setSelectedTeamId(presetTeamId);
    if (!selectedChannelId) setSelectedChannelId(presetChannelId);
  }, [
    hideTeamChannelPickers,
    channelReady,
    currentProjectPreset,
    selectedTeamId,
    selectedChannelId,
  ]);
  const projectPresetHasSharingUrl = Boolean(
    currentProjectPreset?.sharingUrl?.trim(),
  );
  const showExcelFromProject =
    Boolean(selectedProjectId) &&
    projectPresetHasSharingUrl &&
    !excelLinkManualEntry &&
    Boolean(sharingUrl.trim());

  return (
    <div className="app">
      {welcomeOpen && (
        <div className={`welcome-overlay welcome-overlay--${welcomePhase}`}>
          <div className="welcome-card" role="status" aria-live="polite">
            {welcomePhase === 'success' && (
              <div className="welcome-confetti" aria-hidden>
                {Array.from({ length: 12 }, (_, i) => (
                  <span key={i} className="welcome-confetti__piece" />
                ))}
              </div>
            )}
            <div className="welcome-header">
              <div className="welcome-badge">
                {welcomePhase === 'loading' ? (
                  <div className="welcome-spinner" aria-hidden />
                ) : welcomePhase === 'success' ? (
                  <span className="welcome-success-icon">✓</span>
                ) : (
                  <span className="welcome-default-icon">✨</span>
                )}
              </div>
            </div>
            <div className="welcome-content">
              <h3>Chào mừng quay lại, {welcomeAccount}</h3>
              {welcomePhase === 'loading' ? (
                <div className="welcome-status">
                  <p className="welcome-status-text welcome-status-text--loading">
                    Đang đồng bộ dữ liệu Teams và làm mới phiên đăng nhập…
                  </p>
                </div>
              ) : welcomePhase === 'success' ? (
                <div className="welcome-status">
                  <p className="welcome-status-text welcome-status-text--success">
                    Kết nối Microsoft thành công. Sẵn sàng thao tác.
                  </p>
                </div>
              ) : (
                <p className="welcome-status-text">Kết nối Microsoft thành công.</p>
              )}
            </div>
            <div className="welcome-credit">
              <p className="welcome-credit__title">Được phát triển bởi</p>
              <div className="welcome-credit__authors">
                <span className="welcome-credit__name">TrungPV</span>
                <span className="welcome-credit__name">ThanhNT</span>
                <span className="welcome-credit__name">ThanhDoan</span>
              </div>
            </div>
          </div>
        </div>
      )}
      <h1>Netko Bridge</h1>
      <p className="app-signature">
        Created by{' '}
        <span className="app-signature__name">TrungPV</span>,{' '}
        <span className="app-signature__name">ThanhNT</span>,{' '}
        <span className="app-signature__name">ThanhDoan</span>
      </p>
      <p className="sub">
        Chọn channel Teams → dán link Excel → xem dữ liệu và đăng thread theo màn hình
        (Azure Graph).
        {' '}
        <a href="/dashboard/jobs">Mở Jobs Dashboard</a>
      </p>
      <section className="card steps-overview">
        <Steps
          current={activeStep}
          onChange={(next) => {
            if (next <= flowStep) setActiveStep(next);
          }}
          size="small"
          items={[
            { title: 'Chọn Team/Channel' },
            { title: 'Mở file Excel' },
            { title: 'Đọc sheet' },
            { title: 'Preview & gửi Teams' },
          ]}
        />
      </section>

      {status && (
        <div style={{ marginBottom: '1rem' }}>
          {/* {status.graphConfigured ? (
            <span className="pill">Graph đã cấu hình</span>
          ) : (
            <span className="pill warn">Chưa cấu hình Graph</span>
          )} */}
          <span className="meta" style={{ display: 'block', marginTop: '0.5rem' }}>
            {status.hint}
          </span>
        </div>
      )}

      {!channelReady && status?.graphConfigured && (
        <div className="channel-gate">
          <strong>Chọn team và một channel</strong> trước khi mở Excel, đọc sheet hoặc
          gửi nội dung lên Teams.
        </div>
      )}

      {status && activeStep === 0 && companyTokenReady && (
        <StepPanel
          step={1}
          currentStep={activeStep + 1}
          className="card--teams-target card--project-zone"
          title="Teams — chọn kênh đích"
        >
          {/* {teamsSend && (
            <p className="sub" style={{ marginTop: 0, marginBottom: 0 }}>
              Danh sách team cache 1 ngày; channel cache 1 giờ sau khi chọn team.
              {teamsSend.hint ? (
                <>
                  {' '}
                  <span className="meta">{teamsSend.hint}</span>
                </>
              ) : null}
            </p>
          )} */}

          <label className="teams-antd-label">
            Dự án (công ty — lưu trên máy chủ)
          </label>
          <Space.Compact block className="teams-antd-compact">
            <Select
              showSearch
              allowClear
              placeholder={
                projectsLoading ? 'Đang tải dự án…' : 'Chọn dự án…'
              }
              className="teams-antd-compact__select"
              value={selectedProjectId || undefined}
              loading={projectsLoading}
              disabled={projectsLoading || projectsIsError}
              onChange={(id) => {
                const value = String(id ?? '');
                setSelectedProjectId(value);
                const p = projects.find((x) => x.id === value);
                if (p) {
                  applyProject(p);
                  const canJump =
                    Boolean(p.teamId?.trim()) &&
                    Boolean(p.channelId?.trim()) &&
                    Boolean(p.sharingUrl?.trim()) &&
                    companyTokenReady;
                  if (canJump) {
                    void resolveLink(p.sharingUrl, {
                      teamId: p.teamId,
                      channelId: p.channelId,
                    });
                  }
                }
              }}
              options={projects.map((p) => ({
                value: p.id,
                label: p.name,
              }))}
              notFoundContent="Chưa có dự án"
            />
            <Button onClick={openCreateProject}>+ Tạo</Button>
            <Button disabled={!selectedProjectId} onClick={openEditProject}>
              Sửa
            </Button>
            <Button
              disabled={!selectedProjectId || Boolean(currentProjectPreset?.reportRootMessageId)}
              onClick={openReportInitModal}
            >
              Tạo report
            </Button>
            <Button
              danger
              disabled={!selectedProjectId}
              onClick={() => void removeCurrentProject()}
            >
              Xóa
            </Button>
          </Space.Compact>
          {projectsIsError && (
            <p className="err" style={{ marginTop: '0.5rem' }}>
              {projectsQueryError instanceof Error
                ? projectsQueryError.message
                : String(projectsQueryError)}
            </p>
          )}
          {!!selectedProjectId && (
            <p className="meta teams-picker__count">
              {hideTeamChannelPickers
                ? 'Team, channel và link Excel lấy từ dự án — chỉnh trong «Sửa» nếu cần đổi.'
                : 'Chọn team/channel bên dưới (hoặc lưu dự án để lần sau bỏ qua bước này).'}
            </p>
          )}

          {showTeamsPresetSummary && (
            <div className="teams-target-compact" style={{ marginTop: '0.75rem' }}>
              <p className="meta" style={{ marginBottom: '0.65rem' }}>
                <strong>{currentProjectPreset?.name}</strong>
                {' · '}
                Team: {teamLabel || '—'}
                {' · '}
                Channel: {channelLabel || '—'}
              </p>
              <Button type="primary" onClick={() => setActiveStep(1)}>
                Tiếp tục — mở Excel
              </Button>
            </div>
          )}

          {showFullTeamChannelPickers && (
            <>
              <label className="teams-antd-label">
                Team và channel
                {/* (gộp một hàng — tìm team trong ô đầu) */}
              </label>
              <Space.Compact block className="teams-antd-compact">
                <Button
                  type="default"
                  icon={<ReloadOutlined />}
                  loading={teamsLoading}
                  disabled={!status?.graphConfigured}
                  onClick={() => void refetchTeams()}
                  title="Làm mới danh sách team"
                >
                  Làm mới
                </Button>
                <Select
                  showSearch
                  allowClear
                  placeholder="Chọn team…"
                  className="teams-antd-compact__select"
                  value={selectedTeamId || undefined}
                  onChange={(id) => {
                    setPendingChannelId(null);
                    setSelectedTeamId(id ?? '');
                  }}
                  options={teams.map((t) => ({
                    value: t.id,
                    label: t.displayName,
                    title: t.description,
                  }))}
                  filterOption={(input, option) => {
                    const id = String(option?.value ?? '');
                    const t = teams.find((x) => x.id === id);
                    if (!t) return false;
                    const q = input.trim().toLowerCase();
                    return (
                      t.displayName.toLowerCase().includes(q) ||
                      (t.description ?? '').toLowerCase().includes(q)
                    );
                  }}
                  optionRender={(option) => {
                    const t = teams.find((x) => x.id === option.value);
                    return (
                      <div className="teams-antd-option">
                        <div className="teams-antd-option__title">
                          {option.label}
                        </div>
                        {t?.description ? (
                          <div className="teams-antd-option__desc">
                            {t.description}
                          </div>
                        ) : null}
                      </div>
                    );
                  }}
                  notFoundContent="Không có team khớp"
                />
                <Select
                  placeholder={
                    !selectedTeamId
                      ? 'Chọn team trước'
                      : channelsLoading
                        ? 'Đang tải channel…'
                        : 'Chọn channel…'
                  }
                  className="teams-antd-compact__select"
                  value={selectedChannelId || undefined}
                  onChange={(id) => setSelectedChannelId(id ?? '')}
                  disabled={!selectedTeamId || channelsLoading}
                  loading={channelsLoading}
                  options={channels.map((c) => ({
                    value: c.id,
                    label: c.membershipType
                      ? `${c.displayName} (${c.membershipType})`
                      : c.displayName,
                  }))}
                  notFoundContent="Không có channel"
                />
              </Space.Compact>
              {selectedTeamId && channelsIsError && (
                <Alert
                  type="error"
                  showIcon
                  style={{ marginTop: 10 }}
                  message="Không tải được danh sách channel"
                  description={
                    channelsQueryError instanceof Error
                      ? channelsQueryError.message
                      : String(channelsQueryError)
                  }
                  action={
                    <Button
                      size="small"
                      type="primary"
                      onClick={() => void refetchChannels()}
                    >
                      Thử lại
                    </Button>
                  }
                />
              )}
              <p className="meta teams-picker__count">
                {teams.length} team
                {selectedTeamId ? ' · đã chọn team' : ''}
                {selectedChannelId ? ' · đã chọn channel' : ''}
              </p>
            </>
          )}

          {teamsLoading && (
            <p className="meta" style={{ marginTop: '0.65rem' }}>
              Đang tải danh sách team…
            </p>
          )}
          {teamsErrMsg && (
            <p className="err" style={{ marginTop: '0.65rem' }}>
              {teamsErrMsg}
            </p>
          )}
          {!teamsLoading &&
            !teamsErrMsg &&
            teams.length === 0 &&
            status?.graphConfigured && (
              <p className="meta" style={{ marginTop: '0.65rem' }}>
                Không có team (hoặc thiếu quyền Team.ReadBasic.All).
              </p>
            )}
          {channelReady && !hideTeamChannelPickers && (
            <p className="meta" style={{ marginTop: '0.65rem' }}>
              Đã chọn channel — có thể tiếp tục với Excel và gửi Teams.
            </p>
          )}
        </StepPanel>
      )}

      {status && activeStep === 0 && !companyTokenReady && (
        <>
          <section className="card card--teams-target">
          <h2>Bước 1 — Teams — chọn kênh đích</h2>
          <Alert
            type="warning"
            showIcon
            message="Cần đăng nhập tài khoản công ty trước"
            description={
              <>
                Đăng nhập bằng tài khoản công ty (ví dụ:{' '}
                <code>example@netko-solution.com</code>) 
                <p>Đăng nhập thành công và tài khoản có quyền thì card Team/Channel sẽ tự hiện và tự tải danh sách.</p>
                {graphAuth?.mode === 'device_code' && (
                  <>
                    <br />
                    <strong>Đăng nhập Microsoft (Device Code):</strong>
                    <br />
                    {graphAuth.deviceLoginUrl ? (
                      <>
                        Mở:{' '}
                        <a
                          href={graphAuth.deviceLoginUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {graphAuth.deviceLoginUrl}
                        </a>
                        <br />
                      </>
                    ) : (
                      <>
                        Bấm thao tác gọi Graph (ví dụ tải team/channel) để sinh mã login.
                        <br />
                      </>
                    )}
                    {graphAuth.deviceLoginCode ? (
                      <>
                        Mã:{' '}
                        <Space size={6} align="center">
                          <code>{graphAuth.deviceLoginCode}</code>
                          <Button
                            size="small"
                            type="text"
                            icon={<CopyOutlined />}
                            aria-label="Copy mã đăng nhập Microsoft"
                            onClick={() => {
                              void navigator.clipboard
                                .writeText(graphAuth.deviceLoginCode ?? '')
                                .then(() => message.success('Đã copy mã đăng nhập.'))
                                .catch(() => message.error('Không thể copy mã. Vui lòng thử lại.'));
                            }}
                          />
                        </Space>
                      </>
                    ) : (
                      graphAuth.deviceLoginMessage ?? ''
                    )}
                  </>
                )}
                {graphAuth?.mode === 'auth_code' && (
                  <>
                    <br />
                    <br />
                    <strong>Đăng nhập Microsoft:</strong>{' '}
                    {graphAuth.account ? `Đã login: ${graphAuth.account}` : 'Chưa login'}
                  </>
                )}
              </>
            }
            action={
              graphAuth?.mode === 'auth_code' ? (
                <Button
                  size="small"
                  type={graphAuth.needsWebLogin ? 'primary' : 'default'}
                  loading={graphAuthLoading}
                  onClick={() => {
                    if (graphAuth.needsWebLogin) {
                      window.location.href = `${apiBase}/graph/login`;
                    } else {
                      void refetchGraphAuth();
                    }
                  }}
                >
                  {graphAuth.needsWebLogin ? 'Login Microsoft' : 'Làm mới'}
                </Button>
              ) : (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Button size="small" onClick={() => void refetchGraphAuth()}>
                    Làm mới
                  </Button>
                </div>
              )
            }
          />
          </section>

        </>
      )}

      {activeStep === 1 && (
        <StepPanel step={2} currentStep={activeStep + 1} title="Link file Excel">
          {showExcelFromProject ? (
            <div className="excel-step-from-project">
              <p className="excel-step-from-project__lead">
                Dự án <strong>{currentProjectPreset?.name}</strong> — file Excel mặc
                định
              </p>
              <div className="excel-step-from-project__url" title={sharingUrl}>
                {truncateMiddle(sharingUrl.trim())}
              </div>
              <Space wrap style={{ marginTop: '0.75rem' }}>
                <Button
                  type="primary"
                  disabled={loading || !channelReady}
                  onClick={() => void resolveLink()}
                >
                  {loading ? 'Đang xử lý…' : 'Mở file và tải danh sách sheet'}
                </Button>
                {/* <Button type="link" onClick={() => setExcelLinkManualEntry(true)}>
                  Nhập link khác (không lưu vào dự án)
                </Button> */}
              </Space>
              <p className="meta" style={{ marginTop: '0.65rem' }}>
                Đổi link : bấm <strong>Sửa</strong> ở bước dự án.
              </p>
            </div>
          ) : (
            <>
              <label htmlFor="url">
                Link chia sẻ file Excel (copy từ Teams / trình duyệt)
              </label>
              <textarea
                id="url"
                value={sharingUrl}
                onChange={(e) => setSharingUrl(e.target.value)}
                placeholder="https://...sharepoint.com/:x:/s/..."
                disabled={!channelReady}
              />
              <div className="row">
                <button
                  type="button"
                  disabled={loading || !channelReady}
                  onClick={() => void resolveLink()}
                >
                  {loading ? 'Đang xử lý…' : 'Mở file và tải danh sách sheet'}
                </button>
              </div>
            </>
          )}
          {resolved && (
            <div className="meta">
              <strong>{resolved.name}</strong>
              {resolved.webUrl && (
                <>
                  {' · '}
                  <a href={resolved.webUrl} target="_blank" rel="noreferrer">
                    Mở trên web
                  </a>
                </>
              )}
              <br />
              <code>driveId</code>: {resolved.driveId.slice(0, 36)}… ·{' '}
              <code>itemId</code>: {resolved.itemId.slice(0, 24)}…
            </div>
          )}
          {error && <p className="err">{error}</p>}
        </StepPanel>
      )}

      {activeStep === 2 && resolved && loading && worksheets.length === 0 && (
        <StepPanel step={3} currentStep={activeStep + 1} title="Chọn tab và đọc dữ liệu">
          <p className="meta" style={{ marginTop: 0, marginBottom: '0.65rem' }}>
            Đang tải danh sách sheet từ file Excel...
          </p>
          <Skeleton active paragraph={{ rows: 3 }} />
        </StepPanel>
      )}

      {activeStep === 2 && resolved && worksheets.length > 0 && (
        <StepPanel step={3} currentStep={activeStep + 1} title="Chọn tab và đọc dữ liệu">
          <p className="meta" style={{ marginTop: 0, marginBottom: '0.65rem' }}>
            Sau khi sửa file trên Excel / SharePoint (đổi tên cột, nội dung…),{' '}
            <strong>bấm lại nút dưới đây</strong> để tải bản mới nhất — không bắt buộc dán
            lại URL nếu vẫn là cùng một file. Chờ file lưu (autosave) xong vài giây rồi bấm.
          </p>
          <label htmlFor="sheet">Sheet (tab Excel)</label>
          <div className="row">
            <select
              id="sheet"
              value={sheet}
              onChange={(e) => setSheet(e.target.value)}
              disabled={!channelReady}
            >
              {worksheets.map((w) => (
                <option key={w.id} value={w.name}>
                  {w.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={loading || !sheet || !channelReady}
              onClick={() => void loadSheet()}
            >
              {loading
                ? 'Đang tải…'
                : grid
                  ? 'Cập nhật vùng dữ liệu từ Excel'
                  : 'Đọc vùng có dữ liệu'}
            </button>
          </div>
          {grid && (
            <p className="meta" style={{ marginTop: '0.75rem' }}>
              {grid.address && (
                <>
                  Vùng: <strong>{grid.address}</strong> ·{' '}
                </>
              )}
              {grid.rowCount} hàng × {grid.columnCount} cột
              {grid.truncated && (
                <>
                  {' '}
                  · <strong>Đã cắt bớt</strong> (sheet lớn — chỉ tải một phần theo giới hạn server)
                </>
              )}
            </p>
          )}
        </StepPanel>
      )}

      {activeStep === 3 && grid && grid.values.length > 0 && !sheetWizardOpen && (
        <section className="card">
          <h2>Dữ liệu (preview)</h2>
          <div className="table-wrap">
            <table>
              <tbody>
                {grid.values.map((row, ri) => (
                  <tr key={ri}>
                    {row.map((cell, ci) => (
                      <td key={ci}>{formatCellForPreview(grid.values, ri, ci, cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeStep === 3 && grid && grid.values.length > 0 && resolved && sheet && (
        <StepPanel
          step={4}
          currentStep={activeStep + 1}
          title="Preview thread theo màn hình"
        >
          <p className="sub" style={{ marginTop: 0, marginBottom: '0.75rem' }}>
            Sheet cần header: <strong>Screen/ Task</strong> (tên màn hình),{' '}
            <strong>Role</strong> (vai trò dòng), <strong>Assignee</strong>, <strong>Status</strong>.
            Sau
            khi <strong>Đọc vùng có dữ liệu</strong>, popup sẽ hướng dẫn xác nhận sheet →
            map email nếu thiếu → <strong>Xem trước bài đăng</strong> Teams.
          </p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="secondary"
              disabled={loading || !channelReady}
              onClick={() => {
                setActiveStep(2);
                void loadSheet();
              }}
            >
              Cập nhật dữ liệu từ Excel
            </button>
            <button
              type="button"
              className="secondary"
              disabled={sheetWizardScanning || loading || !channelReady}
              onClick={() => scanAssignees()}
            >
              Quét lại / map Assignee
            </button>
            <button
              type="button"
              disabled={previewLoading || loading || !channelReady}
              onClick={() => void fetchPublishPreview()}
            >
              {previewLoading ? 'Đang tạo preview…' : 'Xem trước bài đăng'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={taskTracksLoading || !channelReady}
              onClick={() => void loadTaskTracks()}
            >
              {taskTracksLoading ? 'Đang tải…' : 'Tải TaskTracking'}
            </button>
          </div>
          {scanHint && (
            <p className="meta" style={{ marginTop: '0.65rem' }}>
              {scanHint}
            </p>
          )}
          {publishResult && (
            <p className="meta" style={{ marginTop: '0.65rem' }}>
              Đã tạo thread: {publishResult.created.join(', ') || '—'} · Bỏ qua (đã
              có): {publishResult.skipped.join(', ') || '—'}
              {publishResult.errors?.length ? (
                <>
                  <br />
                  <span className="err">
                    Lỗi:{' '}
                    {publishResult.errors
                      .map((e) => `${e.screenName}: ${e.error}`)
                      .join('; ')}
                  </span>
                </>
              ) : null}
            </p>
          )}
          {taskTracks.length > 0 && (
            <div style={{ marginTop: '0.85rem' }}>
              <h3 className="table-section-title">TaskTracking (DB)</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Màn hình</th>
                      <th>messageId</th>
                      <th>Đã xong</th>
                      <th>Resolved tasks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {taskTracks.map((t) => (
                      <tr key={t.screenName}>
                        <td>{t.screenName}</td>
                        <td className="cell-mono">
                          {t.messageId.slice(0, 12)}…
                        </td>
                        <td>{t.isFinalResolved ? 'Có' : 'Chưa'}</td>
                        <td>{(t.resolvedTasks ?? []).join(', ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </StepPanel>
      )}

      {/* {grid && grid.values.length > 0 && (
        <section className="card">
          <h2>Bước 3 — Gửi preview bảng lên Teams</h2>
          <p className="sub" style={{ marginTop: 0, marginBottom: '0.75rem' }}>
            Gửi toàn bộ lưới Excel dưới dạng HTML (khác với thread theo màn hình ở trên).
          </p>

          <label htmlFor="mentions" style={{ marginTop: '0.85rem' }}>
            Email (tùy chọn) để @mention — cách nhau bởi dấu phẩy
          </label>
          <textarea
            id="mentions"
            className="mentions-input"
            value={mentionEmails}
            onChange={(e) => setMentionEmails(e.target.value)}
            placeholder="user1@company.com, user2@company.com"
            rows={2}
            disabled={!channelReady}
          />
          <div className="row" style={{ marginTop: '0.75rem' }}>
            <button
              type="button"
              disabled={sendLoading || !canSendTeams}
              onClick={() => void sendToTeams()}
            >
              {sendLoading ? 'Đang gửi…' : 'Gửi bảng preview lên Teams'}
            </button>
          </div>
          {!canSendTeams && grid && status?.graphConfigured && (
            <p className="meta" style={{ marginTop: '0.5rem' }}>
              Cần chọn team và channel đích, và đã đọc dữ liệu sheet.
            </p>
          )}
          {sendResult && (
            <p className="meta" style={{ marginTop: '0.75rem' }}>
              Đã gửi. messageId: <code>{sendResult.messageId}</code>
              {sendResult.webUrl && (
                <>
                  {' · '}
                  <a href={sendResult.webUrl} target="_blank" rel="noreferrer">
                    Mở trên Teams
                  </a>
                </>
              )}
            </p>
          )}
        </section>
      )} */}

      {grid && grid.values.length === 0 && (
        <p className="empty">Sheet trống hoặc không đọc được usedRange.</p>
      )}

      <Modal
        open={projectModalOpen}
        onCancel={() => {
          setProjectModalOpen(false);
          setError(null);
        }}
        onOk={() => saveProject()}
        okText={projectEditId ? 'Cập nhật dự án' : 'Tạo dự án'}
        cancelText="Hủy"
        confirmLoading={projectSaveLoading}
        title={projectEditId ? 'Sửa dự án' : 'Tạo dự án mới'}
        width="min(820px, calc(100vw - 24px))"
        okButtonProps={{
          disabled: !isProjectFormValid,
        }}
        destroyOnClose
        classNames={{
          header: 'project-preset-modal__header',
          body: 'project-preset-modal__body',
          footer: 'project-preset-modal__footer',
        }}
        styles={{
          body: { paddingTop: 8 },
        }}
      >
        <div className="project-preset-form">
          <p className="project-preset-tenant-hint">
            {projectEditId ? (
              <>
                Tenant (Entra):{' '}
                <code>
                  {projects.find((x) => x.id === projectEditId)?.tenantId ?? '—'}
                </code>
              </>
            ) : (
              <>Tenant lưu kèm dự án lấy từ cấu hình máy chủ (GRAPH_TENANT_ID).</>
            )}
          </p>
          <div className="project-preset-field">
            <div className="project-preset-label">
              Tên dự án <span className="project-preset-required">*</span>
            </div>
            <Input
              value={projectNameInput}
              onChange={(e) => setProjectNameInput(e.target.value)}
              placeholder="Ví dụ: Mobile Banking Q4"
              status={projectNameError ? 'error' : undefined}
              allowClear
            />
            {projectNameError && (
              <p className="project-preset-error">{projectNameError}</p>
            )}
          </div>
          <div className="project-preset-field">
            <div className="project-preset-label">
              Team  <span className="project-preset-required">*</span>
            </div>
            <p className="project-preset-hint">
              Chọn từ danh sách hoặc dán Team ID (GUID) vào ô dưới.
            </p>
            <Select
              showSearch
              allowClear
              className="project-preset-select"
              value={projectTeamIdInput || undefined}
              placeholder="Chọn team…"
              status={projectTeamError ? 'error' : undefined}
              options={teams.map((t) => ({ value: t.id, label: t.displayName }))}
              onChange={(id) => {
                setProjectTeamIdInput(String(id ?? ''));
                setProjectChannelIdInput('');
              }}
              notFoundContent="Không có team — nhập ID thủ công"
            />
            <Input
              className="project-preset-id-input"
              value={projectTeamIdInput}
              onChange={(e) => setProjectTeamIdInput(e.target.value)}
              placeholder="Team ID (nếu chọn tay)"
              status={projectTeamError ? 'error' : undefined}
            />
            {projectTeamError && (
              <p className="project-preset-error">{projectTeamError}</p>
            )}
          </div>
          <div className="project-preset-field">
            <div className="project-preset-label">
              Channel  <span className="project-preset-required">*</span>
            </div>
            <p className="project-preset-hint">
              Chọn team trước, rồi chọn channel hoặc dán Channel ID.
            </p>
            <Select
              showSearch
              allowClear
              className="project-preset-select"
              value={projectChannelIdInput || undefined}
              placeholder={
                projectTeamIdInput.trim()
                  ? 'Chọn channel…'
                  : 'Chọn team trước'
              }
              loading={projectModalChannelsLoading}
              disabled={!projectTeamIdInput.trim()}
              status={projectChannelError ? 'error' : undefined}
              options={projectModalChannels.map((c) => ({
                value: c.id,
                label: c.membershipType
                  ? `${c.displayName} (${c.membershipType})`
                  : c.displayName,
              }))}
              onChange={(id) => setProjectChannelIdInput(String(id ?? ''))}
              notFoundContent="Không có channel — nhập ID thủ công"
            />
            <Input
              className="project-preset-id-input"
              value={projectChannelIdInput}
              onChange={(e) => setProjectChannelIdInput(e.target.value)}
              placeholder="Channel ID (nếu chọn tay)"
              status={projectChannelError ? 'error' : undefined}
            />
            {projectChannelError && (
              <p className="project-preset-error">{projectChannelError}</p>
            )}
          </div>
          <div className="project-preset-field">
            <div className="project-preset-label">Link Excel </div>
            <p className="project-preset-hint">Tuỳ chọn — link chia sẻ SharePoint.</p>
            <Input
              value={projectSharingUrlInput}
              onChange={(e) => setProjectSharingUrlInput(e.target.value)}
              placeholder="https://...sharepoint.com/..."
              allowClear
            />
          </div>
          <div className="project-preset-field">
            <div className="project-preset-label">GitHub Repo</div>
            <p className="project-preset-hint">
              Dạng owner/repo hoặc link GitHub đầy đủ.
            </p>
            <Input
              value={projectGithubRepoInput}
              onChange={(e) => setProjectGithubRepoInput(e.target.value)}
              placeholder="org/repo hoặc https://github.com/org/repo"
              status={projectGithubError ? 'error' : undefined}
              allowClear
            />
            {projectGithubError && (
              <p className="project-preset-error">{projectGithubError}</p>
            )}
          </div>
          <div className="project-preset-field">
            <div className="project-preset-label">GitLab Project</div>
            <p className="project-preset-hint">
              Dạng group/project, numeric ID hoặc link GitLab đầy đủ.
            </p>
            <Input
              value={projectGitlabPathInput}
              onChange={(e) => setProjectGitlabPathInput(e.target.value)}
              placeholder="group/project hoặc https://gitlab.com/group/project"
              status={projectGitlabError ? 'error' : undefined}
              allowClear
            />
            {projectGitlabError && (
              <p className="project-preset-error">{projectGitlabError}</p>
            )}
          </div>
          <div className="project-preset-field">
            <div className="project-preset-label">Báo cáo 17:00</div>
            <p className="project-preset-hint">
              Bật/Tắt theo dự án.
            </p>
            <div>
            <Switch
              checked={projectDailyReportEnabledInput}
              onChange={(v) => setProjectDailyReportEnabledInput(v)}
              checkedChildren="Bật"
              unCheckedChildren="Tắt"
              style={{ width: 150, }}
            />
            </div>
            
            <div style={{ marginTop: 10 }}>
              <Button
                onClick={() => void runDailySummaryNow()}
                loading={runDailySummaryLoading}
                disabled={!projectEditId || Boolean(dailySummaryLockedHint)}
              >
                Tổng hợp ngay
              </Button>
              {!projectEditId && (
                <p className="project-preset-hint" style={{ marginTop: 8 }}>
                  Lưu dự án trước, sau đó mở lại popup Sửa để chạy "Tổng hợp ngay".
                </p>
              )}
              {dailySummaryLockedHint && (
                <p className="project-preset-error" style={{ marginTop: 8 }}>
                  {dailySummaryLockedHint}
                </p>
              )}
            </div>
          </div>
          {projectEditId && (
            <p className="project-preset-hint" style={{ marginTop: 0 }}>
              Root report messageId:{' '}
              <code>
                {projects.find((x) => x.id === projectEditId)?.reportRootMessageId ?? '—'}
              </code>
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={reportInitModalOpen}
        onCancel={() => {
          if (reportInitLoading) return;
          setReportInitModalOpen(false);
        }}
        onOk={() => void initReportThread()}
        okText="Khởi tạo"
        cancelText="Hủy"
        confirmLoading={reportInitLoading}
        okButtonProps={{
          disabled: Boolean(
            projects.find((x) => x.id === reportInitProjectIdInput.trim())
              ?.reportRootMessageId,
          ),
        }}
        title="Khởi tạo report thread"
        width={520}
      >
        <div className="project-preset-form">
          <div className="project-preset-field">
            <div className="project-preset-label">Project ID</div>
            <p className="project-preset-hint">
              Nhập projectId cần tạo root post báo cáo (chỉ tạo 1 lần).
            </p>
            <Input
              value={reportInitProjectIdInput}
              onChange={(e) => setReportInitProjectIdInput(e.target.value)}
              placeholder="Ví dụ: cmny7uot1000010h1reml339l"
              allowClear
            />
          </div>
          {(() => {
            const p = projects.find((x) => x.id === reportInitProjectIdInput.trim());
            if (!p) return null;
            return (
              <p className="project-preset-hint" style={{ marginTop: 0 }}>
                Dự án: <strong>{p.name}</strong>
                {' · '}
                {p.reportRootMessageId
                  ? 'Đã có report thread, không cần tạo lại.'
                  : 'Chưa có report thread.'}
              </p>
            );
          })()}
        </div>
      </Modal>

      <Modal
        open={sheetWizardOpen}
        title="Sheet và map Assignee"
        width={960}
        maskClosable={false}
        onCancel={() => {
          if (mapSaveLoading || sheetWizardScanning) return;
          setSheetWizardOpen(false);
          setSheetWizardPhase('preview');
        }}
        footer={null}
        destroyOnClose={false}
      >
        <Steps
          size="small"
          current={sheetWizardPhase === 'map' ? 1 : 0}
          items={[
            { title: 'Xác nhận vùng dữ liệu' },
            { title: 'Map email' },
          ]}
          style={{ marginBottom: 16 }}
        />
        {sheetWizardPhase === 'preview' && grid && (
          <>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              message='Kiểm tra lưới đã đọc. Cột "Screen/ Task" dùng để gom thread theo màn hình. Bấm "Tiếp tục" để quét Assignee và đối chiếu DB.'
            />
            {grid.address ? (
              <p className="meta" style={{ marginTop: 0 }}>
                Vùng: <strong>{grid.address}</strong> · {grid.rowCount} hàng ×{' '}
                {grid.columnCount} cột
                {grid.truncated ? ' · chỉ một phần (giới hạn server)' : ''}
              </p>
            ) : (
              <p className="meta" style={{ marginTop: 0 }}>
                {grid.rowCount} hàng × {grid.columnCount} cột
                {grid.truncated ? ' · chỉ một phần (giới hạn server)' : ''}
              </p>
            )}
            <div className="sheet-wizard-grid">
              <div className="table-wrap">
                <table>
                  <tbody>
                    {grid.values.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci}>{formatCellForPreview(grid.values, ri, ci, cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div
              style={{
                marginTop: 16,
                display: 'flex',
                gap: 8,
                justifyContent: 'flex-end',
              }}
            >
              <Button
                onClick={() => {
                  setSheetWizardOpen(false);
                  setSheetWizardPhase('preview');
                }}
                disabled={sheetWizardScanning}
              >
                Đóng
              </Button>
              <Button
                type="primary"
                loading={sheetWizardScanning}
                onClick={() => void executeScanAndContinue()}
              >
                Dữ liệu đúng, tiếp tục
              </Button>
            </div>
          </>
        )}
        {sheetWizardPhase === 'map' && (
          <>
            <p className="meta" style={{ marginTop: 0 }}>
              Nhập email Azure AD cho từng nickname (cột Assignee trên sheet). Có thể chỉ
              điền một phần: khi lưu, hệ thống cảnh báo nickname bỏ trống sẽ không được
              @mention.
            </p>
            {mapModalNicknames.map((nick) => (
              <div className="modal-row" key={nick}>
                <label htmlFor={`em-${nick}`}>{nick}</label>
                <input
                  id={`em-${nick}`}
                  type="email"
                  autoComplete="email"
                  value={mapEmails[nick] ?? ''}
                  onChange={(e) =>
                    setMapEmails((prev) => ({ ...prev, [nick]: e.target.value }))
                  }
                  placeholder="user@company.com (để trống nếu tạm chưa map)"
                />
              </div>
            ))}
            <div
              style={{
                marginTop: 16,
                display: 'flex',
                gap: 8,
                justifyContent: 'flex-end',
                flexWrap: 'wrap',
              }}
            >
              <Button
                onClick={() => setSheetWizardPhase('preview')}
                disabled={mapSaveLoading || sheetWizardScanning}
              >
                Quay lại
              </Button>
              <Button
                type="primary"
                loading={mapSaveLoading}
                onClick={() => void commitMapEmails()}
              >
                {mapSaveLoading ? 'Đang lưu…' : 'Lưu và tra Graph'}
              </Button>
            </div>
            {mapError && (
              <Alert type="error" showIcon style={{ marginTop: 12 }} message={mapError} />
            )}
          </>
        )}
      </Modal>

      {publishPreviewOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-preview-title"
        >
          <div
            className="modal-panel modal-panel--preview"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="publish-preview-title">Xem trước bài đăng Teams</h3>
            <div className="project-preset-field" style={{ marginTop: '0.75rem' }}>
              <div className="project-preset-label">
                Giọng thông báo
              </div>
              <Select
                className="project-preset-select"
                value={messageToneKey}
                options={(messageToneCatalog?.options ?? []).map((o) => ({
                  value: o.key,
                  label: `${o.label} - ${o.description}`,
                }))}
                onChange={(v) => {
                  const nextTone = String(v);
                  setMessageToneKey(nextTone);
                  void fetchPublishPreview(nextTone);
                }}
              />
            </div>
            <p className="meta" style={{ marginTop: 0 }}>
              Nội dung gần đúng tin nhắn gốc (phần @mention sẽ được Graph thêm khi gửi).
              Chỉ các màn hình <strong>sẽ tạo mới</strong> mới được gửi lên channel; bản ghi
              đã có trong DB vẫn hiển thị để đối chiếu.
            </p>
            {publishPreviewMissingWarn.length > 0 && (
              <Alert
                type="warning"
                showIcon
                style={{ marginTop: '0.75rem' }}
                message="Một số Assignee chưa map email"
                description={`Các nickname sau sẽ không được @mention: ${publishPreviewMissingWarn.join(', ')}.`}
              />
            )}
            <div className="preview-post-card preview-reply-card">
              <h4>Preview reply milestone</h4>
              <p className="meta" style={{ margin: '0.35rem 0 0' }}>
                Mention sẽ đứng trước nội dung khi gửi thực tế.
              </p>
              <div className="preview-html">
                {buildReplyPreviewText(messageToneKey)}
              </div>
            </div>
            <div style={{ maxHeight: '50vh', overflow: 'auto', marginTop: '0.75rem' }}>
              {previewLoading
                ? Array.from({ length: 2 }).map((_, idx) => (
                    <div className="preview-post-card" key={`sk_${idx}`}>
                      <Skeleton active paragraph={{ rows: 5 }} />
                    </div>
                  ))
                : publishPreviews.map((p) => (
                    <div className="preview-post-card" key={p.screenName}>
                      <h4>
                        {p.screenName}
                        {p.willCreate ? (
                          <span className="preview-badge preview-badge--yes">
                            Sẽ tạo mới
                          </span>
                        ) : (
                          <span className="preview-badge preview-badge--skip">
                            Bỏ qua khi gửi - Đã có post tương ứng trên teams
                          </span>
                        )}
                      </h4>
                      {p.skipReason && (
                        <p className="meta" style={{ margin: '0.25rem 0 0' }}>
                          {p.skipReason}
                        </p>
                      )}
                      <p className="meta" style={{ margin: '0.35rem 0 0' }}>
                        Email mention:{' '}
                        {p.mentionEmails.length ? p.mentionEmails.join(', ') : '—'}
                      </p>
                      <div
                        className="preview-html"
                        dangerouslySetInnerHTML={{ __html: p.html }}
                      />
                    </div>
                  ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                disabled={publishLoading}
                onClick={() => void confirmPublishThreads()}
              >
                {publishLoading ? 'Đang gửi…' : 'Gửi lên Teams'}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={publishLoading}
                onClick={() => {
                  setPublishPreviewOpen(false);
                  setPublishPreviewMissingWarn([]);
                }}
              >
                Hủy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatCell(v: string | number | boolean): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPreviewHtml(grid: UsedRange): string {
  const title = escapeHtml(grid.worksheetName);
  const rows = grid.values
    .map(
      (row, ri) =>
        `<tr>${row.map((c, ci) => `<td>${escapeHtml(formatCellForPreview(grid.values, ri, ci, c))}</td>`).join('')}</tr>`,
    )
    .join('');
  return `<p><strong>Netko Bridge</strong> — sheet «${title}»</p><table border="1" cellpadding="4">${rows}</table>`;
}

function formatCellForPreview(
  values: (string | number | boolean)[][],
  rowIdx: number,
  colIdx: number,
  v: string | number | boolean,
): string {
  if (rowIdx <= 0) return formatCell(v);
  const header = String(values[0]?.[colIdx] ?? '')
    .trim()
    .toLowerCase();
  if (header === 'start' || header === 'end') {
    return formatDateCell(v);
  }
  return formatCell(v);
}

function formatDateCell(v: string | number | boolean): string {
  if (v === null || v === undefined || v === '') return '';
  const raw =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())
        ? Number(v.trim())
        : NaN;
  if (Number.isFinite(raw) && raw > 0) {
    // Excel serial date -> JS Date (day 1 = 1899-12-31; adjust with 1899-12-30 baseline)
    const ms = Math.round((raw - 25569) * 86_400_000);
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = String(d.getFullYear());
      return `${dd}/${mm}/${yyyy}`;
    }
  }
  return formatCell(v);
}

function buildReplyPreviewText(toneKey: string): string {
  if (toneKey === 'snappy') {
    return '✅ BA (DoanThanh) đã hoàn thành. Mọi người để ý và tiếp tục công việc nhé (FE, BE) 🚀';
  }
  if (toneKey === 'professional') {
    return '✅ BA (DoanThanh) đã hoàn thành. Mọi người để ý và tiếp tục công việc nhé (FE, BE) 💪';
  }
  return '✅ BA (DoanThanh) đã hoàn thành. Mọi người để ý và tiếp tục công việc nhé (FE, BE) ⚡';
}

function StepPanel(props: {
  step: number;
  title: string;
  currentStep: number;
  className?: string;
  children: ReactNode;
}) {
  const { step, title, currentStep, className, children } = props;
  const status =
    currentStep > step ? 'done' : currentStep === step ? 'active' : 'todo';
  return (
    <section className={`card step-panel ${className ?? ''}`}>
      <div className="step-panel__head">
        <h2>
          Bước {step} — {title}
        </h2>
        <span className={`step-panel__state step-panel__state--${status}`}>
          {status === 'done' ? 'Hoàn tất' : status === 'active' ? 'Đang làm' : 'Chờ'}
        </span>
      </div>
      {children}
    </section>
  );
}
