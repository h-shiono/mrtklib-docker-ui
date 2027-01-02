import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  AppShell,
  Box,
  Button,
  Card,
  Grid,
  Group,
  ScrollArea,
  SegmentedControl,
  Chip,
  Stack,
  Tabs,
  Text,
  Title,
  useMantineColorScheme,
  ActionIcon,
  Code,
  Alert,
  Select,
} from '@mantine/core';
import {
  IconSun,
  IconMoon,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconDownload,
  IconInfoCircle,
  IconTrash,
  IconPlus,
} from '@tabler/icons-react';
import { PostProcessingConfiguration  } from './components';
import { ResultViewer } from './components/viewer';
import { ConsoleFrame } from './components/ConsoleFrame';
import { RealTimeProcessing, type RtLiveStatus } from './components/RealTimeProcessing';
import { qualityColor, qualityLabel, qualityTextColor } from './utils/quality';
import { liveState, STATUS_COLOR, type LiveState } from './utils/status';
import { LiveDot } from './components/common/LiveDot';
import { MrtklibLogo } from './components/common/MrtklibLogo';
import { FailureCause } from './components/common/FailureCause';
import { lastErrorLine } from './utils/logSeverity';
import { useApiHealth } from './hooks/useApiHealth';
import { useReportLive } from './hooks/useReportLive';
import { StatusBadge } from './components/common/StatusBadge';
import { ConfigFieldset, LockedNotice } from './components/common/ConfigLock';
import { ConversionPanel, type ConvertTool } from './components/ConversionPanel';
import { StreamPathHelp } from './components/StreamPathHelp';
import { SignOutButton } from './components/SignOutButton';
import { ClasPipelinePanel } from './components/ClasPipelinePanel';
import { StreamMonitorPanel } from './components/StreamMonitorPanel';
import { MaskedPathInput } from './components/common/MaskedPathInput';
import { NtripPathFields } from './components/common/NtripPathFields';
import { randomUUID } from './utils/uuid';
import { GnssTimeConverter } from './components/tools/GnssTimeConverter';
import { useDownloadCredentials, type DownloadSource } from './components/tools/downloader/api';
import { CredentialsPanel } from './components/tools/downloader/CredentialsPanel';
import { DownloaderPanel } from './components/tools/downloader/DownloaderPanel';
import { ToolsSidebar } from './components/tools/ToolsSidebar';
import { AiSettingsPanel } from './components/tools/AiSettingsPanel';
import { configToBackend } from './utils/configToBackend';
import { ObsViewerModal } from './components/obsViewer';
import type { ProcessStatus } from './components';
import { useWebSocket } from './hooks';
import { useUnmounted } from './hooks/useUnmounted';
import type { LogMessage } from './hooks';
import * as mrtkRelayApi from './api/mrtkRelay';
import * as mrtkPostApi from './api/mrtkPost';
import type { MrtkPostConfig } from './types/mrtkPostConfig';
import { DEFAULT_MRTK_POST_CONFIG } from './types/mrtkPostConfig';
import type { InputStream, OutputStream, StreamType } from './types/streamConfig';
import { isNtripType } from './utils/ntripPath';
import type { BuilderConfig } from './types/streamConfig';
import { generateRelayArgs, parseRelayArgs } from './utils/streamArgs';
import { hasMaskedPassword } from './utils/maskPath';
import { FONT_SIZE, MONO } from './utils/typography';
import { ConfigSelect } from './components/common/ConfigSelect';
import { FormRow } from './components/common/FormRow';
import { StreamCardHeader } from './components/common/StreamCardHeader';
import { FORM_LABEL_GAP, FORM_ROW_HEIGHT, MIN_PANEL_HEIGHT, SCREEN_HEIGHT } from './utils/formLayout';
import { useElementSize, useLocalStorage } from '@mantine/hooks';
import { WorkspaceTabBar } from './components/common/WorkspaceTabBar';
import type { ViewMode } from './components/viewer';
import { LogView } from './components/common/LogView';
import { EmptyState } from './components/common/EmptyState';
import { emptyOutputText, TRACE_OFF_TEXT } from './utils/emptyText';
import { StreamWorkspace } from './components/StreamWorkspace';
import { BAUD_RATES, BrowserSerialSession, DEFAULT_BAUD, isPickerCancelled, webSerialAvailable } from './utils/webSerial';

/** Web Serial works in this browser and page (Chrome / Edge, localhost or https). */
const BROWSER_SERIAL_AVAILABLE = webSerialAvailable();
import { useUnseenErrors } from './hooks/useUnseenErrors';

function ColorSchemeToggle() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();

  return (
    <ActionIcon
      variant="default"
      size="lg"
      onClick={() => setColorScheme(colorScheme === 'dark' ? 'light' : 'dark')}
      aria-label="Toggle color scheme"
    >
      {colorScheme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
    </ActionIcon>
  );
}

interface PostProcessingRightPanelProps {
  processStatus: ProcessStatus;
  progress: {
    epoch: string;
    quality: number;
    ns: number | null;
    ratio: number | null;
  } | null;
  logLines: string[];
  /** Why the run failed, when known (#202). */
  failure: string | null;
  outputFile: string;
  /** The config writes the CLAS L6 source into the GGA station id. */
  clasSource: boolean;
  /** Debug Trace is off, so a run writes no trace file. */
  traceOff: boolean;
}

const PP_VIEWS: ViewMode[] = ['2d', 'enu', 'map'];
const DEFAULT_PP_VIEWS: ViewMode[] = ['2d'];

function PostProcessingRightPanel({
  processStatus,
  progress,
  logLines,
  failure,
  outputFile,
  clasSource,
  traceOff,
}: PostProcessingRightPanelProps) {
  const [rightTab, setRightTab] = useState<string | null>('chart');
  const [refreshKey, setRefreshKey] = useState(0);
  const [prevStatus, setPrevStatus] = useState(processStatus);
  const { ref: contentRef, height: contentAreaHeight } = useElementSize();
  const [storedViews, setChartViews] = useLocalStorage<string[]>({
    key: 'mrtk-pp-chart-views',
    defaultValue: DEFAULT_PP_VIEWS,
  });
  // A stored value may be stale or hand-edited (L28); at least one view shows.
  const known = PP_VIEWS.filter((v) => Array.isArray(storedViews) && storedViews.includes(v));
  const shownViews = known.length > 0 ? known : DEFAULT_PP_VIEWS;
  const chartViews: string[] = shownViews;
  const unseenErrors = useUnseenErrors(logLines, rightTab === 'console');

  // Auto-refresh chart when processing completes
  if (prevStatus !== processStatus) {
    setPrevStatus(processStatus);
    // Also after a Stop: the partial output is worth a look.
    if (processStatus === 'success' || (prevStatus === 'stopping' && processStatus === 'stopped')) {
      setRefreshKey((k) => k + 1);
    }
  }

  // Result summary strip content
  const renderSummaryStrip = () => {
    if (processStatus === 'running') {
      return (
        <Group justify="space-between" px="sm" py={6}>
          <Group gap="xs">
            {progress ? (
              <>
                <Box style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: qualityColor(progress.quality) }} />
                <Text fw={600} style={{ fontSize: FONT_SIZE.label, color: qualityTextColor(progress.quality) }}>
                  {qualityLabel(progress.quality).toUpperCase()}
                </Text>
                <Text size="xs" ff="monospace" style={{ fontSize: FONT_SIZE.label }}>
                  {progress.epoch}
                </Text>
              </>
            ) : (
              <Text c="dimmed" style={{ fontSize: FONT_SIZE.label }}>Processing…</Text>
            )}
          </Group>
          <Group gap="xs">
            {progress?.ns !== null && progress?.ns !== undefined && (
              <Text c="dimmed" style={{ fontFamily: MONO, fontSize: FONT_SIZE.label }}>Sat {progress.ns}</Text>
            )}
            {progress?.ratio !== null && progress?.ratio !== undefined && (
              <Text c="dimmed" style={{ fontFamily: MONO, fontSize: FONT_SIZE.label }}>ratio {progress.ratio.toFixed(1)}</Text>
            )}
          </Group>
        </Group>
      );
    }

    if (processStatus === 'success') {
      return (
        <Group justify="space-between" px="sm" py={6}>
          <Group gap="xs">
            <StatusBadge tone="ok">Complete</StatusBadge>
            <Code style={{ fontSize: FONT_SIZE.label }}>{outputFile}</Code>
          </Group>
          <Button
            variant="light"
            leftSection={<IconDownload size={12} />}
            size="compact-xs"
            component="a"
            href={`/api/files/download?path=${encodeURIComponent(outputFile)}`}
            download
          >
            Download
          </Button>
        </Group>
      );
    }

    if (processStatus === 'stopping') {
      return (
        <Group justify="center" px="sm" py={6}>
          <Text c="dimmed" style={{ fontSize: FONT_SIZE.label }}>Stopping mrtk post…</Text>
        </Group>
      );
    }

    if (processStatus === 'stopped') {
      return (
        <Group justify="center" px="sm" py={6} wrap="nowrap">
          <div style={{ flexShrink: 0 }}>
            <StatusBadge tone="off">Stopped</StatusBadge>
          </div>
          <Text size="xs" c="dimmed">Stopped by user; any output written so far is incomplete.</Text>
        </Group>
      );
    }

    if (processStatus === 'error') {
      return (
        <Group justify="center" px="sm" py={6} wrap="nowrap">
          <div style={{ flexShrink: 0 }}>
            <StatusBadge tone="error">Error</StatusBadge>
          </div>
          {failure
            ? <FailureCause cause={failure} icon={false} />
            : <Text size="xs" c="dimmed">Processing failed. Check console for details.</Text>}
        </Group>
      );
    }

    // idle: the views below show this file if an earlier run left one
    return (
      <Group gap="xs" px="sm" py={6} wrap="nowrap">
        <Text c="dimmed" style={{ fontSize: FONT_SIZE.label }}>Output</Text>
        <Text c="dimmed" truncate style={{ minWidth: 0, fontFamily: MONO, fontSize: FONT_SIZE.label }}>{outputFile}</Text>
      </Group>
    );
  };

  const contentHeight = Math.max(MIN_PANEL_HEIGHT, contentAreaHeight);

  // Until a run has ended, a missing output file is no error.
  const missingText =
    processStatus === 'idle' ? emptyOutputText(false, 'Execute')
    : processStatus === 'running' || processStatus === 'stopping' ? emptyOutputText(true)
    : undefined;

  return (
    <Card withBorder p={0} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* 1. Result summary strip */}
      <Box
        style={{
          borderBottom: '1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-5))',
          flexShrink: 0,
        }}
      >
        {renderSummaryStrip()}
      </Box>

      {/* 2. Tab bar + 3. Content area */}
      <Tabs
        value={rightTab}
        onChange={setRightTab}
        keepMounted={false}
        style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}
      >
        <WorkspaceTabBar
          px="sm"
          tabs={[
            { value: 'chart', label: 'Chart' },
            { value: 'solution', label: 'Solution' },
            { value: 'console', label: 'Console', alert: unseenErrors },
            { value: 'trace', label: 'Trace' },
          ]}
          right={<>
            {rightTab === 'chart' && (
              <Chip.Group multiple value={chartViews} onChange={(v) => { if (v.length) setChartViews(v); }}>
                <Group gap={6} wrap="nowrap">
                  <Chip value="2d" size="xs" variant="light">2D</Chip>
                  <Chip value="enu" size="xs" variant="light">ENU</Chip>
                  <Chip value="map" size="xs" variant="light">Map</Chip>
                </Group>
              </Chip.Group>
            )}
            {rightTab === 'solution' && (
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                onClick={() => setRefreshKey((k) => k + 1)}
                title="Refresh"
              >
                <IconRefresh size={14} />
              </ActionIcon>
            )}
          </>}
        />

        {/* Chart tab */}
        <div ref={contentRef} style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <Tabs.Panel value="chart">
          <ResultViewer
            filePath={outputFile}
            maxHeight={contentHeight}
            refreshKey={refreshKey}
            views={shownViews}
            clasSource={clasSource}
            missingText={missingText}
          />
        </Tabs.Panel>

        {/* Solution tab */}
        <Tabs.Panel value="solution">
          <SolutionView
            outputFile={outputFile}
            refreshKey={refreshKey}
            maxHeight={contentHeight}
            missingText={missingText}
          />
        </Tabs.Panel>

        {/* Console tab */}
        <Tabs.Panel value="console">
          <LogView
            lines={logLines}
            height={contentHeight}
            active={rightTab === 'console'}
            wrap
            severity
            running={processStatus === 'running' || processStatus === 'stopping'}
            startLabel="Execute"
            cap={500}
          />
        </Tabs.Panel>

        {/* Trace tab */}
        <Tabs.Panel value="trace">
          <SolutionView
            outputFile={outputFile ? outputFile + '.trace' : ''}
            refreshKey={refreshKey}
            maxHeight={contentHeight}
            fromEnd
            missingText={traceOff ? TRACE_OFF_TEXT : missingText}
            noun="trace file"
            wrapToggle
          />
        </Tabs.Panel>
        </div>
      </Tabs>

    </Card>
  );
}

const FILE_NOT_FOUND = 'File not found';

// Lines fetched for the Solution / Trace views.
const VIEW_MAX_LINES = 5000;

/** Displays a text output file (solution or trace) in a scrollable monospace
 *  block. `fromEnd` shows the last lines instead of the first; `searchable`
 *  adds a search / filter toolbar over the loaded lines. */
function SolutionView({
  outputFile,
  refreshKey,
  maxHeight,
  fromEnd = false,
  noun = 'solution file',
  wrapToggle = false,
  missingText,
}: {
  outputFile: string;
  refreshKey: number;
  maxHeight: number;
  fromEnd?: boolean;
  noun?: string;
  wrapToggle?: boolean;
  /** Shown instead of an error when the file does not exist. */
  missingText?: string;
}) {
  // `path` is the server-resolved path (a relative entry resolves under /workspace).
  const [loaded, setContent] = useState<{ path: string; content: string; returned: number; total: number } | null>(null);
  const loadedContent = loaded?.content ?? null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const content = outputFile ? loadedContent : null;
  // Split once per load, so the search toolbar does not rescan on every render.
  const lines = useMemo(() => (content ? content.replace(/\n$/, '').split('\n') : []), [content]);

  // Enter the loading state while rendering, not from the fetch effect
  const loadKey = `${refreshKey}:${outputFile}`;
  const [startedLoadKey, setStartedLoadKey] = useState<string | null>(null);
  if (!outputFile) {
    // A fetch cancelled by clearing the path never clears these itself
    if (startedLoadKey !== null) {
      setStartedLoadKey(null);
      setLoading(false);
      setError(null);
    }
  } else if (startedLoadKey !== loadKey) {
    setStartedLoadKey(loadKey);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!outputFile) return;
    let cancelled = false;

    const params = new URLSearchParams({ path: outputFile, max_lines: String(VIEW_MAX_LINES) });
    if (fromEnd) params.set('from_end', 'true');
    fetch(`/api/files/read?${params}`)
      .then((res) => {
        if (res.status === 404) throw new Error(FILE_NOT_FOUND);
        if (!res.ok) throw new Error(`Failed to load: ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setContent({
            path: data.path || outputFile,
            content: data.content || '',
            returned: data.returned_lines ?? 0,
            total: data.total_lines ?? 0,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load file');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [outputFile, refreshKey, fromEnd]);

  const consoleBg = 'var(--app-console-bg)';

  if (loading) {
    return (
      <EmptyState height={maxHeight} style={{ backgroundColor: consoleBg }}>Loading {noun}…</EmptyState>
    );
  }

  if (error) {
    return (
      <EmptyState height={maxHeight} style={{ backgroundColor: consoleBg }}>
        {error === FILE_NOT_FOUND && missingText ? missingText : error}
      </EmptyState>
    );
  }

  if (!content) {
    return (
      <EmptyState height={maxHeight} style={{ backgroundColor: consoleBg }}>No {noun} to display</EmptyState>
    );
  }

  // Only part of a long file is shown: say which part, and offer the whole file.
  const partial = loaded && loaded.returned < loaded.total;
  const NOTE_H = 24;

  return (
    <>
      {partial && (
        <Group gap={6} wrap="nowrap" px={12} h={NOTE_H} style={{ backgroundColor: consoleBg }}>
          <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: FONT_SIZE.label }} truncate>
            Showing the {fromEnd ? 'last' : 'first'} {loaded.returned.toLocaleString()} of{' '}
            {loaded.total.toLocaleString()} lines (search covers these only)
          </Text>
          {loaded.path.startsWith('/workspace/') && (
            <Button
              variant="light"
              leftSection={<IconDownload size={12} />}
              size="compact-xs"
              component="a"
              href={`/api/files/download?path=${encodeURIComponent(loaded.path)}`}
              download
              style={{ flexShrink: 0 }}
            >
              Download
            </Button>
          )}
        </Group>
      )}
      <LogView
        lines={lines}
        height={partial ? maxHeight - NOTE_H : maxHeight}
        live={false}
        wrapToggle={wrapToggle}
      />
    </>
  );
}

/** The cause of a failed `mrtk post` job from its status: the error the
 *  backend caught, else the exit code. The generic "see logs" text is no cause. */
function failureFromStatus(error: string | null | undefined, returnCode: number | null | undefined): string | null {
  if (error && error !== 'Processing failed (see logs)') return error;
  if (returnCode != null && returnCode !== 0) return `mrtk post exited with code ${returnCode}`;
  return null;
}

/** Backend job status → page status. */
const JOB_STATUS: Record<string, ProcessStatus> = {
  running: 'running',
  completed: 'success',
  failed: 'error',
  stopped: 'stopped',
};

function PostProcessingPanel({ onNavigateToAiSettings, aiConfigured, configOpen = true, onToggleConfig, onLiveChange }: { onNavigateToAiSettings?: () => void; aiConfigured?: boolean; configOpen?: boolean; onToggleConfig?: () => void; onLiveChange?: (state: LiveState | null) => void }) {
  const [roverFile, setRoverFile] = useState('/workspace/rover.obs');
  const [baseFile, setBaseFile] = useState('');
  const [navFile, setNavFile] = useState('/workspace/nav.nav');
  const [correctionFiles, setCorrectionFiles] = useState<string[]>(['', '']);
  const [outputFile, setOutputFile] = useState('/workspace/output.pos');
  const [processStatus, setProcessStatus] = useState<ProcessStatus>('idle');
  useReportLive(onLiveChange, [processStatus]);
  const [logLines, setLogLines] = useState<string[]>([]);
  // Why the last run failed, as the backend reported it (#202).
  const [failureReported, setFailure] = useState<string | null>(null);
  const failure = processStatus === 'error' ? failureReported ?? lastErrorLine(logLines) : null;
  const [config, setConfig] = useState<MrtkPostConfig>(DEFAULT_MRTK_POST_CONFIG);

  // Modes that require a base station
  const needsBase = ['dgps', 'kinematic', 'static', 'fixed', 'moving-base'].includes(
    config.positioning.positioningMode,
  );

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  // Output of a job followed after a reload: the form shows its defaults, not
  // that job's settings, so the result panel reads the job's own file.
  const [adoptedOutput, setAdoptedOutput] = useState<string | null>(null);
  const [qcModalOpened, setQcModalOpened] = useState(false);
  const [progress, setProgress] = useState<{
    epoch: string;
    quality: number;
    ns: number | null;
    ratio: number | null;
  } | null>(null);

  // Use ref for jobId to avoid WebSocket reconnection when jobId changes
  // Updated synchronously in handleStart (not via useEffect) to avoid timing gaps
  const jobIdRef = useRef<string | null>(null);



  // WebSocket connection for real-time logs
  useWebSocket({
    onMessage: useCallback((message: LogMessage) => {
      // Only process messages for our job (use ref to avoid reconnection)
      if (message.process_id === jobIdRef.current) {
        if (message.type === 'log' && message.message) {
          setLogLines((prev) => [...prev.slice(-500), message.message!]);
        }
        if (message.type === 'progress') {
          setProgress({
            epoch: message.epoch || '',
            quality: message.quality ?? 0,
            ns: message.ns ?? null,
            ratio: message.ratio ?? null,
          });
        }
        if (message.type === 'status' && message.status) {
          const newStatus = JOB_STATUS[message.status] || 'idle';
          // A late 'running' must not undo a Stop the backend has not confirmed.
          setProcessStatus((prev) => (prev === 'stopping' && newStatus === 'running' ? prev : newStatus));
          if (newStatus === 'error') {
            setFailure(failureFromStatus(message.details?.error, message.details?.return_code));
          }
          if (newStatus !== 'running') {
            setIsLoading(false);
          }
        }
      }
    }, []),
    onConnect: useCallback(() => {}, []),
    onDisconnect: useCallback(() => {}, []),
  });

  // Convert frontend config to backend format (camelCase -> snake_case)
  const buildBackendConfig = useCallback(() => configToBackend(config), [config]);

  const handleExportConf = async () => {
    try {
      await mrtkPostApi.exportConf(buildBackendConfig());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export conf');
    }
  };

  const handleStart = async () => {
    if (!config) {
      setError('Configuration not set');
      return;
    }

    // Validate inputs
    if (!roverFile || !navFile || !outputFile) {
      setError('Please provide all required input files');
      return;
    }

    if (needsBase && !baseFile) {
      setError('Please provide base station observation file for the selected positioning mode');
      return;
    }

    setIsLoading(true);
    setError(null);
    setFailure(null);
    setLogLines([]);
    setProgress(null);
    // Forget the previous job first: until the new id arrives, the status
    // poll must not run against the old one (its 404 would end this run).
    jobIdRef.current = null;
    setJobId(null);
    setAdoptedOutput(null);
    setProcessStatus('running');

    try {
      const backendConfig = buildBackendConfig();

      // Build time_range from config.time (only if any setting is enabled)
      const t = config.time;
      const timeRange = (t?.startEnabled || t?.endEnabled || (t?.interval && t.interval > 0))
        ? {
            start_time: t.startEnabled ? `${t.startDate} ${t.startTime}` : undefined,
            end_time: t.endEnabled ? `${t.endDate} ${t.endTime}` : undefined,
            interval: t.interval > 0 ? t.interval : undefined,
          }
        : undefined;

      const response = await mrtkPostApi.executeMrtkPost({
        input_files: {
          rover_obs_file: roverFile,
          base_obs_file: needsBase ? baseFile : undefined,
          nav_file: navFile,
          correction_files: correctionFiles.filter((f) => f.trim() !== ''),
          output_file: outputFile,
        },
        config: backendConfig as unknown as MrtkPostConfig,
        time_range: timeRange,
      });

      // Set ref synchronously BEFORE state update so WebSocket handler can
      // match messages immediately (useEffect would run after next render)
      jobIdRef.current = response.job_id;
      setJobId(response.job_id);
      setLogLines((prev) => [...prev, `[INFO] Job started: ${response.job_id}`]);
      // Stop needs the job id; from here on it can be sent.
      setIsLoading(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start processing';
      setError(message);
      setLogLines((prev) => [...prev, `[ERROR] ${message}`]);
      setFailure(message);
      setProcessStatus('error');
      setIsLoading(false);
    }
  };

  // Polling fallback: check job status via REST API when running.
  // This catches completion even if WebSocket messages are missed.
  useEffect(() => {
    if ((processStatus !== 'running' && processStatus !== 'stopping') || !jobId) return;
    // Responses that arrive after this effect was cleaned up (job changed or
    // finished) belong to an old poll and must not touch the current run.
    let cancelled = false;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/mrtk-post/status/${jobId}`);
        if (cancelled) return;
        if (res.status === 404) {
          // The server no longer knows this job (backend restarted, or its
          // result was pruned): stop waiting instead of polling forever.
          setProcessStatus('idle');
          setIsLoading(false);
          setLogLines((prev) => [
            ...prev,
            '[WARN] Job status is no longer available on the server (restarted or expired); check the output file.',
          ]);
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.status === 'stopped') {
          setProcessStatus('stopped');
          setIsLoading(false);
        } else if (data.status === 'completed' || data.status === 'failed') {
          setProcessStatus(JOB_STATUS[data.status] || 'idle');
          setIsLoading(false);
          if (data.status === 'completed') {
            setLogLines((prev) => [...prev, `[INFO] Processing completed (return code: ${data.return_code ?? 0})`]);
          } else {
            setLogLines((prev) => [...prev, `[ERROR] Processing failed: ${data.error_message || 'see logs'}`]);
            // The WebSocket status may have been missed: keep its cause if it came.
            setFailure((prev) => prev ?? failureFromStatus(
              data.return_code == null ? data.error_message : undefined, data.return_code,
            ));
          }
        }
      } catch {
        // Ignore polling errors
      }
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [processStatus, jobId]);

  // After a page reload, follow the job the server is still running, so the
  // screen shows it and Stop can end it (#234).
  useEffect(() => {
    let cancelled = false;
    mrtkPostApi.getActiveJob().then((job) => {
      if (cancelled || !job || jobIdRef.current) return;
      jobIdRef.current = job.job_id;
      setJobId(job.job_id);
      setAdoptedOutput(job.output_file ?? null);
      setProcessStatus('running');
      setLogLines((prev) => [
        ...prev,
        `[INFO] Following ${job.job_id}, already running on the server` +
          `${job.output_file ? ` (output ${job.output_file})` : ''}; earlier log lines are not shown.`,
      ]);
    }).catch(() => {
      // No API: the health check reports it.
    });
    return () => { cancelled = true; };
  }, []);

  // Stop asks the backend to end mrtk post and stays 'stopping' (locked,
  // header dot) until it confirms (#234).
  const handleStop = async () => {
    const id = jobIdRef.current;
    if (!id) return;
    setProcessStatus('stopping');
    setLogLines((prev) => [...prev, '[INFO] Stopping mrtk post...']);
    try {
      const result = await mrtkPostApi.stopMrtkPost(id);
      if (jobIdRef.current !== id) return;
      if (result === null) {
        setProcessStatus('idle');
        setLogLines((prev) => [
          ...prev,
          '[WARN] Job status is no longer available on the server (restarted or expired); check the output file.',
        ]);
        return;
      }
      // 'running' = still stopping: the WebSocket and the poll bring the end.
      if (result.status === 'running') return;
      setProcessStatus(JOB_STATUS[result.status] || 'idle');
      if (result.status === 'failed') {
        setFailure((prev) => prev ?? failureFromStatus(result.error_message, result.return_code));
      }
    } catch (err) {
      if (jobIdRef.current !== id) return;
      const message = err instanceof Error ? err.message : 'Failed to stop processing';
      setError(`Stop failed: ${message}`);
      setLogLines((prev) => [...prev, `[ERROR] Stop failed: ${message}`]);
      setProcessStatus((prev) => (prev === 'stopping' ? 'running' : prev));
    }
  };

  return (
    <>
    <ConsoleFrame
      configOpen={configOpen}
      onToggleConfig={onToggleConfig ?? (() => {})}
      config={
        <Stack gap="xs" h="100%">
          <PostProcessingConfiguration
            onConfigChange={setConfig}
            onNavigateToAiSettings={onNavigateToAiSettings}
            aiConfigured={aiConfigured}
            roverFile={roverFile}
            onRoverFileChange={setRoverFile}
            baseFile={baseFile}
            onBaseFileChange={setBaseFile}
            navFile={navFile}
            onNavFileChange={setNavFile}
            correctionFiles={correctionFiles}
            onCorrectionFilesChange={setCorrectionFiles}
            outputFile={outputFile}
            onOutputFileChange={(path) => {
              // A path the user sets replaces the followed job's file.
              setAdoptedOutput(null);
              setOutputFile(path);
            }}
            needsBase={needsBase}
            processStatus={processStatus}
            isLoading={isLoading}
            onExecute={handleStart}
            onStop={handleStop}
            onExportConf={handleExportConf}
            onQcPreview={() => setQcModalOpened(true)}
            roverFileValid={!!roverFile}
            onCollapse={onToggleConfig}
          />

          {/* Error Display */}
          {error && (
            <Alert color="red" icon={<IconInfoCircle size={14} />} p="xs" withCloseButton onClose={() => setError(null)}>
              <Text size="xs">{error}</Text>
            </Alert>
          )}
        </Stack>
      }
      workspace={
        <PostProcessingRightPanel
          processStatus={processStatus}
          progress={progress}
          logLines={logLines}
          failure={failure}
          outputFile={adoptedOutput ?? outputFile}
          clasSource={config.positioning.positioningMode === 'ppp-rtk' && config.output.clasNmeaSourceId}
          traceOff={config.output.debugTrace === 'off'}
        />
      }
    />

    <ObsViewerModal
      opened={qcModalOpened}
      onClose={() => setQcModalOpened(false)}
      obsFile={roverFile}
      navFile={navFile || undefined}
    />
    </>
  );
}

// --- Stream Relay: Multi-Stream ---

const DEFAULT_SS_INPUT: InputStream = {
  id: 'input-1',
  type: 'tcpcli',
  path: '192.168.1.100:2101',
};

const DEFAULT_SS_OUTPUT: OutputStream = {
  id: 'output-1',
  type: 'file',
  path: '/workspace/output.ubx',
};

interface RelayStream {
  id: string;
  name: string;
  status: 'idle' | 'running' | 'error';
  processId: string | null;
  input: InputStream;
  outputs: OutputStream[];
  logLines: string[];
}

interface StreamTypeOption { value: StreamType; label: string; disabled?: boolean }

const STREAM_TYPE_OPTIONS: StreamTypeOption[] = [
  { value: 'serial', label: 'Serial' },
  { value: 'tcpcli', label: 'TCP Client' },
  { value: 'tcpsvr', label: 'TCP Server' },
  { value: 'ntripcli', label: 'NTRIP' },
  { value: 'file', label: 'File' },
];
/** NTRIP Server (push) and NTRIP Caster are output-only roles, so they are
 *  offered on outputs only (see StreamPathHelp "output only"). */
const OUTPUT_TYPE_OPTIONS: StreamTypeOption[] = [
  ...STREAM_TYPE_OPTIONS,
  { value: 'ntripsvr', label: 'NTRIP Server' },
  { value: 'ntripcas', label: 'NTRIP Caster' },
];
/** Inputs also take a serial port this page opens (Web Serial, #136). */
const INPUT_TYPE_OPTIONS: StreamTypeOption[] = [
  ...STREAM_TYPE_OPTIONS,
  { value: 'browser', label: 'Browser serial', disabled: !BROWSER_SERIAL_AVAILABLE },
];

const DEFAULT_PATH_FOR_TYPE: Record<StreamType, string> = {
  browser: DEFAULT_BAUD,
  serial: 'ttyUSB0:115200',
  tcpcli: '192.168.1.100:2101',
  tcpsvr: ':2101',
  // NTRIP types start empty so the structured fields show their placeholders
  // instead of prefilled host/password text that looks like real input.
  ntripcli: '',
  ntripsvr: '',
  ntripcas: '',
  file: '/workspace/output.ubx',
};

const PATH_PLACEHOLDER_FOR_TYPE: Record<StreamType, string> = {
  browser: '',
  serial: 'ttyUSB0:115200',
  tcpcli: '192.168.1.100:2101',
  tcpsvr: ':2101',
  ntripcli: 'user:pass@host:port/mount',
  ntripsvr: ':password@host:port/mount',
  ntripcas: '[user:pass@]:port/mount',
  file: '/workspace/output.ubx',
};

const MAX_RELAY_LOG_LINES = 500;
/** mrtk relay: one input and four outputs (MAXSTR 5). With four, the
 *  message tap shares a TCP Server output, or the stream has none (#136). */
const MAX_RELAY_OUTPUTS = 4;

const RELAY_STATE_TO_STATUS: Record<string, RelayStream['status']> = {
  idle: 'idle', starting: 'running', running: 'running',
  stopping: 'running', stopped: 'idle', error: 'error',
};

function newRelayStream(name: string): RelayStream {
  return {
    id: randomUUID(),
    name,
    status: 'idle',
    processId: null,
    input: { ...DEFAULT_SS_INPUT, id: randomUUID() },
    outputs: [{ ...DEFAULT_SS_OUTPUT, id: randomUUID() }],
    logLines: [],
  };
}

/** The single default stream a fresh page starts with, not yet used or edited */
function isPristineRelayStream(s: RelayStream): boolean {
  return s.status === 'idle' && !s.processId && s.logLines.length === 0
    && s.input.type === DEFAULT_SS_INPUT.type && s.input.path === DEFAULT_SS_INPUT.path
    && s.outputs.length === 1
    && s.outputs[0].type === DEFAULT_SS_OUTPUT.type && s.outputs[0].path === DEFAULT_SS_OUTPUT.path;
}

/** Rebuild a stream card for a relay the backend runs but this page did not start */
function adoptRelayStream(r: mrtkRelayApi.RelayStreamInfo): RelayStream {
  const { input: parsed, outputs = [] } = parseRelayArgs(r.args);
  // A Browser serial input is shown by its port's name; the form keeps a baud rate.
  const input = parsed?.type === 'browser' ? { ...parsed, path: DEFAULT_BAUD } : parsed;
  return {
    id: randomUUID(),
    name: r.name,
    status: RELAY_STATE_TO_STATUS[r.state] ?? 'idle',
    processId: r.id,
    input: input ? { ...input, id: randomUUID() } : { ...DEFAULT_SS_INPUT, id: randomUUID() },
    outputs: outputs.map((o) => ({ ...o, id: randomUUID() })),
    logLines: r.log.slice(-MAX_RELAY_LOG_LINES),
  };
}

/**
 * Bring the stream list in line with the backend after a page load or a
 * WebSocket reconnect: refresh state and log of the streams this page knows,
 * and adopt the running relays it does not, so they can be monitored and stopped.
 */
function reconcileRelayStreams(
  prev: RelayStream[],
  remote: mrtkRelayApi.RelayStreamInfo[],
  changedSince: Set<string>,
): RelayStream[] {
  // Relays this page started or stopped after the list was requested are
  // newer here than in the list: leave them alone, and never re-adopt them
  remote = remote.filter((r) => !changedSince.has(r.id));
  const byId = new Map(remote.map((r) => [r.id, r]));
  let next = prev.map((s) => {
    if (!s.processId || changedSince.has(s.processId)) return s;
    const r = byId.get(s.processId);
    if (!r) return { ...s, status: 'idle' as const, processId: null };
    const status = RELAY_STATE_TO_STATUS[r.state] ?? 'idle';
    return {
      ...s,
      status,
      processId: status === 'idle' ? null : s.processId,
      logLines: r.log.length > 0 ? r.log.slice(-MAX_RELAY_LOG_LINES) : s.logLines,
    };
  });
  const known = new Set(prev.map((s) => s.processId));
  const adopted = remote
    .filter((r) => !known.has(r.id) && RELAY_STATE_TO_STATUS[r.state] === 'running')
    .map(adoptRelayStream);
  if (adopted.length === 0) return next;
  if (next.length === 1 && isPristineRelayStream(next[0])) next = [];
  return [...next, ...adopted];
}

/** A password still masked as *** (e.g. in an adopted stream) cannot be sent */
function needsPassword(stream: RelayStream): boolean {
  return [stream.input, ...stream.outputs].some((c) => hasMaskedPassword(c.path));
}

function MultiStreamPanel({ onLiveChange }: { onLiveChange?: (state: LiveState | null) => void }) {
  const [streams, setStreams] = useState<RelayStream[]>(() => [newRelayStream('Stream 1')]);
  const [selectedStreamId, setActiveStreamId] = useState<string>(streams[0].id);
  // Adopting relays may replace the selected stream; fall back to the first
  const activeStreamId = streams.some((s) => s.id === selectedStreamId) ? selectedStreamId : streams[0].id;
  useReportLive(onLiveChange, streams.map((s) => s.status));
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());

  // When this page last started or stopped each relay, or saw it stop over
  // the WebSocket (performance.now()): a list requested earlier is older
  const localChangeAtRef = useRef<Map<string, number>>(new Map());

  // Ref for process-id-to-stream-id mapping (avoids re-creating WS callback)
  const processMapRef = useRef<Map<string, string>>(new Map());
  // Serial ports this page opened for Browser serial streams, by card id.
  // Each runs on its own: leaving the page keeps it sending until it stops.
  const serialRef = useRef<Map<string, BrowserSerialSession>>(new Map());
  const unmounted = useUnmounted(() => serialRef.current.forEach((s) => void s.close()));

  // Keep processMapRef in sync
  useEffect(() => {
    const map = new Map<string, string>();
    for (const s of streams) {
      if (s.processId) map.set(s.processId, s.id);
    }
    processMapRef.current = map;
  }, [streams]);


  // WebSocket
  useWebSocket({
    onMessage: useCallback((message: LogMessage) => {
      if (!message.process_id) return;
      // Record a stop even for a relay not mapped yet (fresh page, list still
      // in flight), so the older list cannot re-adopt it as running
      if (message.type === 'status' && message.status
          && RELAY_STATE_TO_STATUS[message.status] !== 'running') {
        localChangeAtRef.current.set(message.process_id, performance.now());
      }
      const streamId = processMapRef.current.get(message.process_id);
      if (!streamId) return;

      if (message.type === 'log' && message.message) {
        setStreams((prev) => prev.map((s) =>
          s.id === streamId ? { ...s, logLines: [...s.logLines.slice(-(MAX_RELAY_LOG_LINES - 1)), message.message!] } : s
        ));
      }
      if (message.type === 'status' && message.status) {
        const newStatus = RELAY_STATE_TO_STATUS[message.status] || 'idle';
        setStreams((prev) => prev.map((s) =>
          s.id === streamId ? { ...s, status: newStatus, processId: newStatus === 'idle' ? null : s.processId } : s
        ));
      }
    }, []),
    // Runs on the first connect and on every reconnect: pick up relays that
    // kept running across a page reload or a dropped connection (#52)
    onConnect: useCallback(() => {
      const requestedAt = performance.now();
      mrtkRelayApi.listStreams()
        .then((remote) => {
          const changedSince = new Set<string>();
          for (const [pid, at] of localChangeAtRef.current) {
            if (at >= requestedAt) changedSince.add(pid);
          }
          setStreams((prev) => reconcileRelayStreams(prev, remote, changedSince));
        })
        .catch(() => { /* keep the current view; the next reconnect retries */ });
    }, []),
    onDisconnect: useCallback(() => {}, []),
  });

  // Helpers to update a single stream
  const updateStream = useCallback((id: string, patch: Partial<RelayStream>) => {
    setStreams((prev) => prev.map((s) => s.id === id ? { ...s, ...patch } : s));
  }, []);

  const handleAddStream = () => {
    if (streams.length >= 4) return;
    const newStream = newRelayStream(`Stream ${streams.length + 1}`);
    setStreams((prev) => [...prev, newStream]);
    setActiveStreamId(newStream.id);
  };

  const handleRemoveStream = (id: string) => {
    const s = streams.find((st) => st.id === id);
    if (s?.status === 'running') return; // Don't remove running streams
    setStreams((prev) => {
      const next = prev.filter((st) => st.id !== id);
      if (next.length === 0) return prev; // Keep at least one
      return next;
    });
    if (activeStreamId === id) {
      const remaining = streams.filter((st) => st.id !== id);
      if (remaining.length > 0) setActiveStreamId(remaining[0].id);
    }
  };

  const buildArgs = (stream: RelayStream): string[] => {
    const config: BuilderConfig = { input: stream.input, outputs: stream.outputs };
    return generateRelayArgs(config);
  };

  const handleStartStream = async (id: string) => {
    const stream = streams.find((s) => s.id === id);
    if (!stream || stream.status === 'running') return;
    if (needsPassword(stream)) {
      updateStream(id, { status: 'error', logLines: [...stream.logLines, '[ERROR] Re-enter the password before starting'] });
      return;
    }

    // A Browser serial input opens its port first: the picker needs this
    // click's user activation, so nothing may be awaited before it (L31).
    let serial: BrowserSerialSession | null = null;
    if (stream.input.type === 'browser') {
      try {
        serial = await BrowserSerialSession.open(stream.input.path, (reason) => {
          serialRef.current.delete(id);
          if (reason) {
            setStreams((prev) => prev.map((s) => (s.id === id
              ? { ...s, logLines: [...s.logLines, `[ERROR] ${reason}`].slice(-MAX_RELAY_LOG_LINES) } : s)));
          }
        });
      } catch (err) {
        if (!isPickerCancelled(err)) {
          updateStream(id, { status: 'error', logLines: [...stream.logLines, `[ERROR] ${err instanceof Error ? err.message : String(err)}`] });
        }
        return;
      }
    }

    setLoadingIds((prev) => new Set(prev).add(id));
    try {
      const args = buildArgs(stream);
      const result = await mrtkRelayApi.startRelay({
        args,
        name: stream.name,
        ...(serial ? { browser_input: serial.label } : {}),
      });
      if (serial && unmounted.current) {
        void serial.close();  // signed out while starting: the relay stops when no page attaches
        return;
      }
      if (serial) {
        serialRef.current.set(id, serial);
        serial.attach(mrtkRelayApi.browserIngestUrl(result.id, result.browser_token ?? ''));
      }
      localChangeAtRef.current.set(result.id, performance.now());
      const receiveOnly = stream.outputs.length === 0 ? ', receive only' : '';
      // A file output that would overwrite an existing file is numbered
      // (_2, _3, ...) by the server; the returned args name the file written.
      // Other outputs can differ too: their password comes back masked.
      const numbered = args.flatMap((a, i) => (
        args[i - 1] === '-out' && a.startsWith('file://') && result.args[i] && result.args[i] !== a
          ? [`[INFO] Target in use, writing to ${result.args[i]}`] : []
      ));
      updateStream(id, {
        processId: result.id,
        status: 'running',
        logLines: [`[INFO] Started (${result.id}${receiveOnly})`, ...numbered],
      });
    } catch (err) {
      void serial?.close();
      updateStream(id, { status: 'error', logLines: [...stream.logLines, `[ERROR] ${err instanceof Error ? err.message : 'Failed to start'}`] });
    } finally {
      setLoadingIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
    }
  };

  const handleStopStream = async (id: string) => {
    const stream = streams.find((s) => s.id === id);
    if (!stream?.processId) return;

    setLoadingIds((prev) => new Set(prev).add(id));
    try {
      await mrtkRelayApi.stopRelay({ process_id: stream.processId });
      localChangeAtRef.current.set(stream.processId, performance.now());
      updateStream(id, { status: 'idle', processId: null });
      void serialRef.current.get(id)?.close();  // the server closes its socket too
    } catch (err) {
      updateStream(id, { logLines: [...stream.logLines, `[ERROR] ${err instanceof Error ? err.message : 'Failed to stop'}`] });
    } finally {
      setLoadingIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
    }
  };

  const handleStartAll = async () => {
    const idle = streams.filter((s) => s.status === 'idle');
    await Promise.allSettled(idle.map((s) => handleStartStream(s.id)));
  };

  const handleStopAll = async () => {
    const running = streams.filter((s) => s.status === 'running');
    await Promise.allSettled(running.map((s) => handleStopStream(s.id)));
  };

  // Input/output config handlers
  const handleInputTypeChange = (streamId: string, type: StreamType) => {
    setStreams((prev) => prev.map((s) =>
      s.id === streamId ? { ...s, input: { ...s.input, type, path: DEFAULT_PATH_FOR_TYPE[type] } } : s
    ));
  };

  const handleInputPathChange = (streamId: string, path: string) => {
    setStreams((prev) => prev.map((s) =>
      s.id === streamId ? { ...s, input: { ...s.input, path } } : s
    ));
  };

  const handleOutputTypeChange = (streamId: string, outputId: string, type: StreamType) => {
    setStreams((prev) => prev.map((s) =>
      s.id === streamId ? {
        ...s,
        outputs: s.outputs.map((o) => o.id === outputId ? { ...o, type, path: DEFAULT_PATH_FOR_TYPE[type] } : o),
      } : s
    ));
  };

  const handleOutputPathChange = (streamId: string, outputId: string, path: string) => {
    setStreams((prev) => prev.map((s) =>
      s.id === streamId ? {
        ...s,
        outputs: s.outputs.map((o) => o.id === outputId ? { ...o, path } : o),
      } : s
    ));
  };

  const handleAddOutput = (streamId: string) => {
    setStreams((prev) => prev.map((s) =>
      s.id === streamId ? {
        ...s,
        outputs: [...s.outputs, { ...DEFAULT_SS_OUTPUT, id: randomUUID() }],
      } : s
    ));
  };

  const handleRemoveOutput = (streamId: string, outputId: string) => {
    setStreams((prev) => prev.map((s) =>
      s.id === streamId ? {
        ...s,
        outputs: s.outputs.filter((o) => o.id !== outputId),
      } : s
    ));
  };

  const statusDotColor = (status: RelayStream['status']) => {
    switch (status) {
      case 'running': return STATUS_COLOR.ok;
      case 'error': return STATUS_COLOR.error;
      default: return STATUS_COLOR.off;
    }
  };

  const runningCount = streams.filter((s) => s.status === 'running').length;
  // Read-only while the relay runs or a start / stop is in flight (#203).
  const relayLocked = (s: RelayStream) => s.status === 'running' || loadingIds.has(s.id);

  return (
    <Grid gutter="md" overflow="hidden" h={{ base: 'auto', md: '100%' }} styles={{ inner: { height: 'calc(100% + var(--mantine-spacing-md))' } }}>
      {/* Left Pane: Stream Cards */}
      <Grid.Col span={{ base: 12, md: 6 }} h={{ base: 'auto', md: '100%' }}>
        <Card withBorder p="xs" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          {/* Header */}
          <Group justify="space-between" mb="xs">
            <Title order={5} size="sm">Streams</Title>
            <Group gap="xs">
              <Button
                variant="light"
                size="compact-xs"
                leftSection={<IconPlus size={12} />}
                onClick={handleAddStream}
                disabled={streams.length >= 4}
              >
                Add Stream
              </Button>
              {runningCount > 0 ? (
                <Button
                  variant="filled"
                  color="red"
                  size="compact-xs"
                  leftSection={<IconPlayerStop size={12} />}
                  onClick={handleStopAll}
                >
                  Stop All
                </Button>
              ) : (
                <Button
                  variant="filled"
                  color="green"
                  size="compact-xs"
                  leftSection={<IconPlayerPlay size={12} />}
                  onClick={handleStartAll}
                >
                  Start All
                </Button>
              )}
            </Group>
          </Group>

          {/* Stream cards */}
          <ScrollArea style={{ flex: 1 }} offsetScrollbars>
            <Stack gap="xs">
              {streams.map((stream) => (
                <Card
                  key={stream.id}
                  withBorder
                  p="xs"
                  onClick={() => setActiveStreamId(stream.id)}
                  style={{ borderColor: activeStreamId === stream.id ? 'var(--mantine-color-blue-5)' : undefined }}
                >
                  <Stack gap="xs">
                    <StreamCardHeader
                      name={stream.name}
                      dotColor={statusDotColor(stream.status)}
                      tone={stream.status === 'running' ? 'ok' : stream.status === 'error' ? 'error' : 'off'}
                      status={stream.status === 'running' ? 'Running' : stream.status === 'error' ? 'Error' : 'Idle'}
                      running={stream.status === 'running'}
                      loading={loadingIds.has(stream.id)}
                      removeDisabled={streams.length <= 1 || stream.status === 'running'}
                      onStart={() => handleStartStream(stream.id)}
                      onStop={() => handleStopStream(stream.id)}
                      onRemove={(e) => {
                        e.stopPropagation(); // the card would select this stream again
                        handleRemoveStream(stream.id);
                      }}
                    />

                    {/* A running relay keeps the paths it started with (#203). */}
                    {relayLocked(stream) && <LockedNotice />}
                    <ConfigFieldset locked={relayLocked(stream)}>
                    <Stack gap="xs">
                    {/* Input */}
                    <FormRow
                      label={<Group gap={4} wrap="nowrap">Input<StreamPathHelp /></Group>}
                      align={isNtripType(stream.input.type) ? 'flex-start' : 'center'}
                    >
                      <Stack gap={6}>
                        <Group gap={FORM_LABEL_GAP} wrap="nowrap">
                          <ConfigSelect
                            value={stream.input.type}
                            onChange={(type) => handleInputTypeChange(stream.id, type)}
                            data={INPUT_TYPE_OPTIONS}
                            style={{ width: 120, flexShrink: 0 }}
                          />
                          {stream.input.type === 'browser' ? (
                            // The port is picked on Start; only the baud rate is set here.
                            <Select
                              aria-label="Baud rate"
                              value={BAUD_RATES.includes(stream.input.path) ? stream.input.path : DEFAULT_BAUD}
                              onChange={(v) => v && handleInputPathChange(stream.id, v)}
                              data={BAUD_RATES.map((b) => ({ value: b, label: `${b} baud` }))}
                              allowDeselect={false}
                              title="The port is chosen when you press Start"
                              styles={{ input: { fontFamily: MONO } }}
                              style={{ flex: 1, minWidth: 0 }}
                            />
                          ) : !isNtripType(stream.input.type) ? (
                            <MaskedPathInput
                              value={stream.input.path}
                              onChange={(v) => handleInputPathChange(stream.id, v)}
                              placeholder={PATH_PLACEHOLDER_FOR_TYPE[stream.input.type]}
                              styles={{ input: { fontFamily: MONO } }}
                              style={{ flex: 1, minWidth: 0 }}
                            />
                          ) : null}
                        </Group>
                        {isNtripType(stream.input.type) && (
                          <NtripPathFields
                            type={stream.input.type}
                            value={stream.input.path}
                            onChange={(v) => handleInputPathChange(stream.id, v)}
                          />
                        )}
                      </Stack>
                    </FormRow>

                    {/* Outputs */}
                    <FormRow
                      label={<Group gap={4} wrap="nowrap">Outputs<StreamPathHelp /></Group>}
                      align="flex-start"
                      trailing={<ActionIcon variant="light" color="blue" size="xs" onClick={() => handleAddOutput(stream.id)} disabled={stream.outputs.length >= MAX_RELAY_OUTPUTS} title={stream.outputs.length >= MAX_RELAY_OUTPUTS ? 'mrtk relay takes up to four outputs' : undefined} aria-label="Add output"> <IconPlus size={10} /> </ActionIcon>}
                    >
                      <Stack gap={6}>
                        {/* No outputs: the relay only receives, to check the input and show its messages */}
                        {stream.outputs.length === 0 && (
                          <Text c="dimmed" style={{ fontSize: FONT_SIZE.label, lineHeight: `${FORM_ROW_HEIGHT}px` }}>
                            None: receive only. Shows the messages; the data is not kept.
                          </Text>
                        )}
                        {stream.outputs.map((output) => (
                          <Stack key={output.id} gap={6}>
                            <Group gap={FORM_LABEL_GAP} wrap="nowrap">
                              <ConfigSelect
                                value={output.type}
                                onChange={(type) => handleOutputTypeChange(stream.id, output.id, type)}
                                data={OUTPUT_TYPE_OPTIONS}
                                style={{ width: 120, flexShrink: 0 }}
                              />
                              {isNtripType(output.type) ? (
                                <Box style={{ flex: 1, minWidth: 0 }} />
                              ) : (
                                <MaskedPathInput
                                  value={output.path}
                                  onChange={(v) => handleOutputPathChange(stream.id, output.id, v)}
                                  placeholder={PATH_PLACEHOLDER_FOR_TYPE[output.type]}
                                  styles={{ input: { fontFamily: MONO } }}
                                  style={{ flex: 1, minWidth: 0 }}
                                />
                              )}
                              <ActionIcon variant="subtle" color="red" size="xs" onClick={() => handleRemoveOutput(stream.id, output.id)} aria-label="Remove output" style={{ flexShrink: 0 }} > <IconTrash size={10} /> </ActionIcon>
                            </Group>
                            {isNtripType(output.type) && (
                              <NtripPathFields
                                type={output.type}
                                value={output.path}
                                onChange={(v) => handleOutputPathChange(stream.id, output.id, v)}
                              />
                            )}
                          </Stack>
                        ))}
                      </Stack>
                    </FormRow>
                    </Stack>
                    </ConfigFieldset>
                  </Stack>
                </Card>
              ))}
            </Stack>
          </ScrollArea>
        </Card>
      </Grid.Col>

      {/* Right Pane: the selected stream's messages, receiver, console and log (#136) */}
      <Grid.Col span={{ base: 12, md: 6 }} h={{ base: 'auto', md: '100%' }}>
        <Card withBorder p={0} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <StreamWorkspace
            streams={streams.map((s) => ({
              id: s.id,
              name: s.name,
              running: s.status === 'running',
              processId: s.processId,
              logLines: s.logLines,
              logCap: MAX_RELAY_LOG_LINES,
            }))}
            activeId={activeStreamId}
            onSelect={setActiveStreamId}
          />
        </Card>
      </Grid.Col>
    </Grid>
  );
}

function StreamRelayView({ onRelayLive, onClasLive }: {
  onRelayLive?: (state: LiveState | null) => void;
  onClasLive?: (state: LiveState | null) => void;
}) {
  const [mode, setMode] = useState<string | null>('multi-stream');
  return (
    <Stack gap="sm" h={SCREEN_HEIGHT}>
      <Tabs value={mode} onChange={setMode}>
        <WorkspaceTabBar
          tabs={[
            { value: 'multi-stream', label: 'Multi-Stream' },
            { value: 'clas', label: 'CLAS to RTCM3' },
          ]}
        />
      </Tabs>
      <div style={{ display: mode === 'multi-stream' ? undefined : 'none', flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <MultiStreamPanel onLiveChange={onRelayLive} />
      </div>
      <div style={{ display: mode === 'clas' ? undefined : 'none', flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <ClasPipelinePanel onLiveChange={onClasLive} />
      </div>
    </Stack>
  );
}

function RealTimePanel({ onNavigateToAiSettings, aiConfigured, configOpen, onToggleConfig, onLiveStatus, onLiveChange }: { onNavigateToAiSettings?: () => void; aiConfigured?: boolean; configOpen?: boolean; onToggleConfig?: () => void; onLiveStatus?: (s: RtLiveStatus | null) => void; onLiveChange?: (state: LiveState | null) => void }) {
  return <RealTimeProcessing onNavigateToAiSettings={onNavigateToAiSettings} aiConfigured={aiConfigured} configOpen={configOpen} onToggleConfig={onToggleConfig} onLiveStatus={onLiveStatus} onLiveChange={onLiveChange} />;
}

// ConversionPanel is now imported from ./components/ConversionPanel

// Primary modes live in the header SegmentedControl; the remaining screens move
// to a secondary "More" menu (console redesign Phase 2).
const PRIMARY_MODES = [
  { value: 'realtime', label: 'Real-time' },
  { value: 'post-processing', label: 'Post-processing' },
] as const;

/** The Tools entries that are converters (Tools → Conversion). */
const isConverter = (id: string): id is ConvertTool => id === 'convbin' || id === 'hatanaka';
/** Tools sidebar items that are forms of the one Downloader panel. */
const DOWNLOAD_TOOLS: Partial<Record<string, DownloadSource>> = {
  'download-cors': 'cors',
  'download-igs': 'igs',
  'download-qzss': 'qzss',
};

const SECONDARY_VIEWS = [
  { value: 'stream-relay', label: 'Streams' },
  { value: 'stream-monitor', label: 'Monitor' },
  { value: 'tools', label: 'Tools' },
] as const;

/** What reports a live process to the header (#202). Conversion is not
 *  reported: App holds its busy state already. */
type LiveSource = 'rt' | 'pp' | 'relay' | 'clas' | 'monitor' | 'conversion';
type ReportedSource = Exclude<LiveSource, 'conversion'>;
const NO_LIVE: Record<ReportedSource, LiveState | null> = {
  rt: null, pp: null, relay: null, clas: null, monitor: null,
};
/** The header item each source's dot appears on. */
const LIVE_SOURCES: Record<string, LiveSource[]> = {
  'realtime': ['rt'],
  'post-processing': ['pp'],
  'stream-relay': ['relay', 'clas'],
  'stream-monitor': ['monitor'],
  'tools': ['conversion'],
};
/** Header item names, for the dot's label. */
const VIEW_NAME: Record<string, string> = Object.fromEntries(
  [...PRIMARY_MODES, ...SECONDARY_VIEWS].map((v) => [v.value, v.label]),
);


/** Bottom status bar: mode and MRTKLIB version, and the live Real-time solution
 *  while another screen is open (Real-time shows it in its own summary). */
function StatusBar({ activeTab, mrtkVersion, rtStatus }: { activeTab: string; mrtkVersion: string; rtStatus: RtLiveStatus | null }) {
  const modeLabel =
    activeTab === 'realtime' ? 'real-time' :
    activeTab === 'post-processing' ? 'post-proc' :
    (SECONDARY_VIEWS.find((v) => v.value === activeTab)?.label.toLowerCase() ?? activeTab);

  const cell = { fontFamily: MONO, fontSize: FONT_SIZE.label } as const;
  const rt = activeTab === 'realtime' ? null : rtStatus;

  return (
    <Group
      h="100%"
      px="md"
      gap={18}
      wrap="nowrap"
      style={{ fontFamily: MONO, fontSize: FONT_SIZE.label, color: 'var(--mantine-color-dimmed)', overflow: 'hidden' }}
    >
      <Text span style={cell}>mode: {modeLabel}</Text>
      {mrtkVersion && (
        <Text span visibleFrom="md" style={cell}>MRTKLIB {mrtkVersion}</Text>
      )}
      {rt && (
        <Group gap={18} ml="auto" wrap="nowrap" style={{ whiteSpace: 'nowrap' }}>
          <Text span style={cell}>Real-time</Text>
          <Text span style={{ ...cell, color: qualityTextColor(rt.quality), fontWeight: 600 }}>
            ● {qualityLabel(rt.quality).toUpperCase()}
          </Text>
          <Text span style={cell}>Sat {rt.satsVisible > 0 ? `${rt.ns}/${rt.satsVisible}` : rt.ns}</Text>
          <Text span style={cell}>ratio {rt.ratio.toFixed(1)}</Text>
          <Text span style={cell}>age {rt.age.toFixed(1)}s</Text>
          <Text span style={cell}>
            {`N ${rt.lat.toFixed(5)}  E ${rt.lon.toFixed(5)}  H ${rt.height.toFixed(1)} m`}
          </Text>
        </Group>
      )}
    </Group>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState<string | null>('realtime');
  const [configOpen, setConfigOpen] = useState(true);
  const toggleConfig = useCallback(() => setConfigOpen((o) => !o), []);
  const [rtStatus, setRtStatus] = useState<RtLiveStatus | null>(null);
  const handleRtStatus = useCallback((s: RtLiveStatus | null) => setRtStatus(s), []);
  const [mrtkVersion, setMrtkVersion] = useState<string>('');
  const [selectedTool, setSelectedToolState] = useState('convbin');
  // The converter on screen. The panel stays mounted while another tool is
  // open, so a running conversion and its log survive.
  const [conversionTool, setConversionTool] = useState<ConvertTool>('convbin');
  // A running conversion keeps its converter: the other converter's form
  // would hide it, also when reached through another tool. Any other tool
  // may be opened; the conversion keeps running.
  const [conversionBusy, setConversionBusy] = useState(false);
  const setSelectedTool = useCallback((id: string) => {
    setSelectedToolState(conversionBusy && isConverter(id) ? conversionTool : id);
  }, [conversionBusy, conversionTool]);
  if (isConverter(selectedTool) && selectedTool !== conversionTool) {
    setConversionTool(selectedTool);
  }
  const showConversion = isConverter(selectedTool);
  const downloadSource = DOWNLOAD_TOOLS[selectedTool] ?? null;
  const { credentials, refresh: refreshCredentials } = useDownloadCredentials();
  const openCredentials = useCallback(() => setSelectedTool('credentials'), [setSelectedTool]);

  const apiHealth = useApiHealth();
  // Live processes per source, for the header dots (#202).
  const [reported, setLive] = useState<Record<ReportedSource, LiveState | null>>(NO_LIVE);
  const reportLive = useMemo(() => {
    const setter = (source: ReportedSource) => (state: LiveState | null) =>
      setLive((prev) => (prev[source] === state ? prev : { ...prev, [source]: state }));
    return {
      rt: setter('rt'), pp: setter('pp'), relay: setter('relay'),
      clas: setter('clas'), monitor: setter('monitor'),
    };
  }, []);
  const live: Record<LiveSource, LiveState | null> = { ...reported, conversion: conversionBusy ? 'running' : null };
  // With the API lost, what the panels last heard is stale: no dot then.
  const liveOf = (view: string): LiveState | null =>
    apiHealth === 'ok'
      ? liveState(LIVE_SOURCES[view]?.map((src) => live[src]) ?? [])
      : null;
  // Mantine keeps an empty section's margin: no section without a dot.
  const mobileDot = (view: string) => {
    const state = liveOf(view);
    return state ? <LiveDot name={VIEW_NAME[view]} live={state} /> : undefined;
  };
  const headerLabel = (view: string) => (
    <>
      {VIEW_NAME[view]}
      <LiveDot name={VIEW_NAME[view]} live={liveOf(view)} />
    </>
  );

  // Lifted AI configuration state — shared across sidebar, PP, RT, and settings panel
  const [aiConfigured, setAiConfigured] = useState(false);
  const refreshAiConfigured = useCallback(() => {
    fetch('/api/ai/settings')
      .then((r) => r.json())
      .then((data) => setAiConfigured(Boolean(data.configured)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    refreshAiConfigured();
  }, [refreshAiConfigured]);

  useEffect(() => {
    // Get MRTKLIB version (from git tag)
    fetch('/api/mrtklib/version')
      .then((res) => res.json())
      .then((data) => {
        setMrtkVersion(data.version || '');
      })
      .catch(() => {
        setMrtkVersion('');
      });
  }, []);

  // Header navigation state (console redesign Phase 2)
  const isPrimaryMode = activeTab === 'realtime' || activeTab === 'post-processing';
  const primaryMode = isPrimaryMode ? (activeTab as string) : '';

  return (
    <AppShell header={{ height: 52 }} footer={{ height: 30 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          {/* Brand + primary mode switch */}
          <Group gap="md" wrap="nowrap">
            <Group gap={9} wrap="nowrap">
              <MrtklibLogo size={24} />
              {/* Name only from md: below it the header buttons need the room. */}
              <Text fw={600} size="sm" visibleFrom="md" style={{ whiteSpace: 'nowrap' }}>
                MRTKLIB Console
              </Text>
            </Group>
            <SegmentedControl
              size="xs"
              visibleFrom="sm"
              value={primaryMode}
              onChange={setActiveTab}
              data={PRIMARY_MODES.map((m) => ({ value: m.value, label: headerLabel(m.value) }))}
              styles={{ label: { fontWeight: 600, paddingLeft: 15, paddingRight: 15 } }}
            />
          </Group>

          {/* Secondary views (flat, right-aligned) + status + theme */}
          <Group gap="sm" wrap="nowrap">
            <Group gap={2} wrap="nowrap" visibleFrom="sm">
              {SECONDARY_VIEWS.map((v) => {
                const active = activeTab === v.value;
                return (
                  <Button
                    key={v.value}
                    size="xs"
                    variant={active ? 'light' : 'subtle'}
                    color={active ? 'blue' : 'gray'}
                    onClick={() => setActiveTab(v.value)}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    {headerLabel(v.value)}
                  </Button>
                );
              })}
            </Group>
            <Box visibleFrom="sm">
              <StatusBadge size="lg" tone={apiHealth === 'ok' ? 'ok' : apiHealth === 'lost' ? 'error' : 'off'}>
                API: {apiHealth.toUpperCase()}
              </StatusBadge>
            </Box>
            <ColorSchemeToggle />
            <SignOutButton />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Main>
        {/* Mobile Tabs */}
        <Tabs
          value={activeTab}
          onChange={setActiveTab}
          variant="pills"
          hiddenFrom="sm"
          mb="md"
        >
          <Tabs.List grow>
            <Tabs.Tab value="post-processing" rightSection={mobileDot('post-processing')}>Post</Tabs.Tab>
            <Tabs.Tab value="realtime" rightSection={mobileDot('realtime')}>RT</Tabs.Tab>
            <Tabs.Tab value="stream-relay" rightSection={mobileDot('stream-relay')}>Streams</Tabs.Tab>
            <Tabs.Tab value="stream-monitor" rightSection={mobileDot('stream-monitor')}>Monitor</Tabs.Tab>
            <Tabs.Tab value="tools" rightSection={mobileDot('tools')}>Tools</Tabs.Tab>
          </Tabs.List>
        </Tabs>

        {/* Tab Content - keep all panels mounted to preserve state */}
        <div style={{ display: activeTab === 'post-processing' ? undefined : 'none' }}>
          <PostProcessingPanel aiConfigured={aiConfigured} onNavigateToAiSettings={() => { setActiveTab('tools'); setSelectedTool('ai-settings'); }} configOpen={configOpen} onToggleConfig={toggleConfig} onLiveChange={reportLive.pp} />
        </div>
        <div style={{ display: activeTab === 'realtime' ? undefined : 'none' }}>
          <RealTimePanel aiConfigured={aiConfigured} onNavigateToAiSettings={() => { setActiveTab('tools'); setSelectedTool('ai-settings'); }} configOpen={configOpen} onToggleConfig={toggleConfig} onLiveStatus={handleRtStatus} onLiveChange={reportLive.rt} />
        </div>
        <div style={{ display: activeTab === 'stream-relay' ? undefined : 'none' }}>
          <StreamRelayView onRelayLive={reportLive.relay} onClasLive={reportLive.clas} />
        </div>
        <div style={{ display: activeTab === 'stream-monitor' ? undefined : 'none' }}>
          <StreamMonitorPanel configOpen={configOpen} onToggleConfig={toggleConfig} onLiveChange={reportLive.monitor} />
        </div>
        <div style={{ display: activeTab === 'tools' ? 'flex' : 'none', width: '100%', height: SCREEN_HEIGHT, overflow: 'hidden', border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-md)', background: 'var(--mantine-color-default)' }}>
          <div style={{ width: 160, flexShrink: 0, borderRight: '1px solid var(--mantine-color-default-border)', overflowY: 'auto' }}>
            <ToolsSidebar selected={selectedTool} onSelect={setSelectedTool} aiConfigured={aiConfigured} credentials={credentials} />
          </div>
          <div style={{ flex: 1, minWidth: 0, display: showConversion ? undefined : 'none' }}>
            <ConversionPanel tool={conversionTool} onBusyChange={setConversionBusy} />
          </div>
          <div style={{ flex: 1, minWidth: 0, display: downloadSource ? undefined : 'none' }}>
            <DownloaderPanel source={downloadSource} credentials={credentials} onOpenCredentials={openCredentials} />
          </div>
          <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: '1.5rem 2rem', display: showConversion || downloadSource ? 'none' : undefined }}>
            {selectedTool === 'time-converter' && <GnssTimeConverter />}
            {selectedTool === 'credentials' && <CredentialsPanel credentials={credentials} onChanged={refreshCredentials} />}
            {selectedTool === 'ai-settings' && <AiSettingsPanel onSettingsSaved={refreshAiConfigured} />}
          </div>
        </div>
      </AppShell.Main>

      <AppShell.Footer>
        <StatusBar activeTab={activeTab ?? ''} mrtkVersion={mrtkVersion} rtStatus={rtStatus} />
      </AppShell.Footer>
    </AppShell>
  );
}

export default App;
