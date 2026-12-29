import { useEffect, useRef, useCallback } from 'react';
import { useLocalStorage, useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import {
  Card,
  Stack,
  Title,
  Group,
  Button,
  ActionIcon,
  Tooltip,
} from '@mantine/core';
import {
  IconPlayerPlay,
  IconPlayerStop,
  IconDownload,
  IconCode,
  IconUpload,
  IconBookmark,
  IconSparkles,
} from '@tabler/icons-react';
import type { MrtkPostConfig } from '../types/mrtkPostConfig';
import { DEFAULT_MRTK_POST_CONFIG } from '../types/mrtkPostConfig';
import { deserializeFormState } from '../utils/formState';
import { ProcessingConfigPanel, TomlDrawer } from './ProcessingConfigTabs';
import { PresetPanel } from './PresetPanel';
import { ConfigAssistantModal } from './ConfigAssistantModal';
import { ConfigCollapseButton } from './ConsoleFrame';
import { StatusBadge } from './common/StatusBadge';
import { liveState, processTone, type ProcessState } from '../utils/status';
import { useConfigLock } from '../hooks/useConfigLock';
import { keepNotInToml, tomlToConfig } from '../utils/tomlImport';
import { PRIMARY_MIN_WIDTH } from '../utils/formLayout';
import { apiErrorMessage } from '../utils/apiError';

interface PostProcessingConfigurationProps {
  onConfigChange: (config: MrtkPostConfig) => void;
  onNavigateToAiSettings?: () => void;
  aiConfigured?: boolean;
  // Execution tab props
  roverFile: string;
  onRoverFileChange: (v: string) => void;
  baseFile: string;
  onBaseFileChange: (v: string) => void;
  navFile: string;
  onNavFileChange: (v: string) => void;
  correctionFiles: string[];
  onCorrectionFilesChange: (v: string[]) => void;
  outputFile: string;
  onOutputFileChange: (v: string) => void;
  needsBase: boolean;
  processStatus: ProcessState;
  isLoading: boolean;
  onExecute: () => void;
  onStop: () => void;
  onExportConf: () => void;
  onQcPreview: () => void;
  roverFileValid: boolean;
  onCollapse?: () => void;
}

export function PostProcessingConfiguration({
  onConfigChange,
  onNavigateToAiSettings,
  aiConfigured,
  roverFile,
  onRoverFileChange,
  baseFile,
  onBaseFileChange,
  navFile,
  onNavFileChange,
  correctionFiles,
  onCorrectionFilesChange,
  outputFile,
  onOutputFileChange,
  needsBase,
  processStatus,
  isLoading,
  onExecute,
  onStop,
  onExportConf,
  onQcPreview,
  roverFileValid,
  onCollapse,
}: PostProcessingConfigurationProps) {
  const [config, setConfig] = useLocalStorage<MrtkPostConfig>({
    key: 'mrtklib-web-ui-mrtk-post-config-v20',
    defaultValue: DEFAULT_MRTK_POST_CONFIG,
    // A config saved by an older UI lacks newer fields: fill them from the defaults.
    deserialize: deserializeFormState,
  });

  // Sync config to parent whenever it changes, including initial localStorage load.
  useEffect(() => {
    onConfigChange(config);
  }, [config, onConfigChange]);

  const handleConfigChange = (newConfig: MrtkPostConfig) => {
    setConfig(newConfig);
  };

  const [tomlOpened, { open: openToml, close: closeToml }] = useDisclosure(false);
  const [presetsOpened, { open: openPresets, close: closePresets }] = useDisclosure(false);
  const [assistantOpened, { open: openAssistant, close: closeAssistant }] = useDisclosure(false);

  // Ref to allow auto-focusing sidebar section on validation error
  const activeSectionRef = useRef<((section: string) => void) | null>(null);

  // Read-only while mrtk post runs, the same test as the header dot (#203).
  const locked = liveState([processStatus]) !== null;
  const unlessLocked = useConfigLock(locked);

  // TOML import
  const importFileRef = useRef<HTMLInputElement>(null);
  const handleImportToml = useCallback(async (file: File) => {
    try {
      const text = await file.text();
      const res = await fetch('/api/config/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toml_content: text }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Import failed' }));
        throw new Error(apiErrorMessage(err, 'Import failed'));
      }
      const { config: parsed } = await res.json();
      const mapped = tomlToConfig(parsed);
      if (!unlessLocked(() => setConfig((prev) => keepNotInToml(mapped, prev)))) return;
      notifications.show({ title: 'Import successful', message: `Loaded ${file.name}`, color: 'green' });
    } catch (e) {
      notifications.show({ title: 'Import failed', message: e instanceof Error ? e.message : 'Unknown error', color: 'red' });
    }
  }, [setConfig, unlessLocked]);

  const handleExecute = useCallback(() => {
    if (!roverFile || !navFile || !outputFile) {
      activeSectionRef.current?.('input-files');
      notifications.show({
        title: 'Missing required files',
        message: 'Please fill in required input files (Rover OBS, Navigation, Output).',
        color: 'red',
      });
      return;
    }
    onExecute();
  }, [roverFile, navFile, outputFile, onExecute]);

  return (
    <>
    <Card withBorder p="xs" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <Stack gap={4} style={{ flex: 1, minHeight: 0 }}>
        {/* Header: title + status + buttons */}
        <Group justify="space-between">
          <Group gap="xs">
            {onCollapse && <ConfigCollapseButton onClick={onCollapse} />}
            <Title order={6} size="sm">Processing Configuration</Title>
          </Group>
          <Group gap="xs">
            <StatusBadge tone={processTone(processStatus)}>{processStatus}</StatusBadge>
            <Tooltip label="Presets">
              <ActionIcon aria-label="Presets" variant="light" color="gray" size={30} onClick={openPresets}>
                <IconBookmark size={16} />
              </ActionIcon>
            </Tooltip>
            {aiConfigured ? (
              <Tooltip label="Config Assistant">
                <ActionIcon aria-label="Config Assistant" variant="light" color="gray" size={30} onClick={openAssistant} disabled={locked}>
                  <IconSparkles size={16} />
                </ActionIcon>
              </Tooltip>
            ) : (
              <Tooltip label="Configure API key in Tools → AI Settings">
                <ActionIcon aria-label="Configure API key in Tools → AI Settings" variant="light" color="gray" size={30} onClick={onNavigateToAiSettings}>
                  <IconSparkles size={16} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label="Import TOML">
              <ActionIcon aria-label="Import TOML" variant="light" color="gray" size={30} onClick={() => importFileRef.current?.click()} disabled={locked}>
                <IconUpload size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="TOML Preview">
              <ActionIcon aria-label="TOML Preview" variant="light" color="gray" size={30} onClick={openToml}>
                <IconCode size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Download TOML">
              <ActionIcon aria-label="Download TOML" variant="light" color="gray" size={30} onClick={onExportConf} disabled={locked}>
                <IconDownload size={16} />
              </ActionIcon>
            </Tooltip>
            <input
              ref={importFileRef}
              type="file"
              accept=".toml"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportToml(f);
                e.target.value = '';
              }}
            />
            {locked ? (
              // Stop waits for the job id (isLoading) and then for the end (#234).
              <Button size="xs" miw={PRIMARY_MIN_WIDTH} color="red" leftSection={<IconPlayerStop size={12} />} onClick={onStop} disabled={isLoading} loading={processStatus === 'stopping'}>
                Stop
              </Button>
            ) : (
              <Button size="xs" miw={PRIMARY_MIN_WIDTH} color="green" leftSection={<IconPlayerPlay size={12} />} onClick={handleExecute} loading={isLoading}>
                Execute
              </Button>
            )}
          </Group>
        </Group>

        {/* Sidebar + form panel */}
        <ProcessingConfigPanel
          config={config}
          onConfigChange={handleConfigChange}
          readOnly={locked}
          activeSectionRef={activeSectionRef}
          execution={{
            roverFile,
            onRoverFileChange,
            baseFile,
            onBaseFileChange,
            navFile,
            onNavFileChange,
            correctionFiles,
            onCorrectionFilesChange,
            outputFile,
            onOutputFileChange,
            needsBase,
            onQcPreview,
            roverFileValid,
          }}
        />
      </Stack>
    </Card>

    <TomlDrawer config={config} opened={tomlOpened} onClose={closeToml} />
    <PresetPanel
      opened={presetsOpened}
      onClose={closePresets}
      mode="post"
      currentConfig={config}
      onLoad={(c) => unlessLocked(() => setConfig((prev) => keepNotInToml(c, prev)))}
      loadDisabled={locked}
    />
    <ConfigAssistantModal
      opened={assistantOpened}
      onClose={closeAssistant}
      mode="post"
      onApply={(mapped) => unlessLocked(() => setConfig((prev) => keepNotInToml({ ...prev, ...mapped } as MrtkPostConfig, prev)))}
    />
    </>
  );
}
