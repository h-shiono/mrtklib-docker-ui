import { Stack, Group, Text, ScrollArea, UnstyledButton } from '@mantine/core';
import { IconClock, IconDownload, IconFileCode, IconFileZip, IconRefresh, IconTools, IconSparkles, IconSettings, IconCheck, IconAlertCircle, IconSatellite, IconWorldDownload, IconBuildingBroadcastTower, IconKey } from '@tabler/icons-react';
import { FONT_SIZE } from '../../utils/typography';
import type { CredentialsMap } from './downloader/api';

interface ToolsSidebarProps {
  selected: string;
  onSelect: (id: string) => void;
  aiConfigured?: boolean;
  /** Accounts of the download sources; null while not known. */
  credentials: CredentialsMap | null;
}

function SidebarGroup({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <Group
        gap={6}
        style={{
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          fontSize: FONT_SIZE.caption,
          padding: '12px 8px 4px',
          userSelect: 'none',
          color: 'var(--mantine-color-dimmed)',
        }}
      >
        {icon}
        <Text size="xs" fw={600} c="dimmed" style={{ fontSize: FONT_SIZE.caption }}>{label}</Text>
      </Group>
      {children}
    </>
  );
}

function SidebarItem({ label, icon, section, active, onClick, status }: {
  label: string;
  icon: React.ReactNode;
  section: string;
  active: string;
  onClick: (s: string) => void;
  /** Shown at the right end of the row. */
  status?: React.ReactNode;
}) {
  const isActive = active === section;
  return (
    <UnstyledButton
      onClick={() => onClick(section)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        width: '100%',
        padding: '6px 8px',
        fontSize: FONT_SIZE.label,
        borderLeft: isActive ? '2px solid var(--mantine-primary-color-filled)' : '2px solid transparent',
        backgroundColor: isActive ? 'var(--mantine-color-default-hover)' : undefined,
        color: isActive ? 'var(--mantine-color-text)' : 'var(--mantine-color-dimmed)',
        fontWeight: isActive ? 500 : 400,
      }}
    >
      {icon}
      <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
      {status}
    </UnstyledButton>
  );
}

const SetIcon = ({ label }: { label: string }) =>
  <IconCheck size={12} color="var(--mantine-color-green-6)" role="img" aria-label={label} />;
const UnsetIcon = ({ label }: { label: string }) =>
  <IconAlertCircle size={12} color="var(--mantine-color-orange-6)" role="img" aria-label={label} />;

/** Not every user needs every account, so some of them set is not a warning. */
function CredentialsStatus({ credentials }: { credentials: CredentialsMap | null }) {
  if (!credentials) return null;
  const all = Object.values(credentials);
  const set = all.filter((c) => c.configured).length;
  if (set === 0) return <UnsetIcon label="No account set" />;
  if (set === all.length) return <SetIcon label="All accounts set" />;
  return <span title={`${set} of ${all.length} accounts set`}>{set}/{all.length}</span>;
}

export function ToolsSidebar({ selected, onSelect, aiConfigured, credentials }: ToolsSidebarProps) {
  return (
    <ScrollArea style={{ width: '100%', height: '100%' }}>
      <Stack gap={0}>
        <SidebarGroup label="CONVERSION" icon={<IconFileCode size={12} />}>
          <SidebarItem label="RINEX Converter" icon={<IconRefresh size={14} />} section="convbin" active={selected} onClick={onSelect} />
          <SidebarItem label="Hatanaka (CRX)" icon={<IconFileZip size={14} />} section="hatanaka" active={selected} onClick={onSelect} />
        </SidebarGroup>
        <SidebarGroup label="UTILITIES" icon={<IconTools size={12} />}>
          <SidebarItem label="Time Converter" icon={<IconClock size={14} />} section="time-converter" active={selected} onClick={onSelect} />
        </SidebarGroup>
        <SidebarGroup label="DOWNLOAD" icon={<IconDownload size={12} />}>
          <SidebarItem label="CORS Stations" icon={<IconBuildingBroadcastTower size={14} />} section="download-cors" active={selected} onClick={onSelect} />
          <SidebarItem label="IGS Products" icon={<IconWorldDownload size={14} />} section="download-igs" active={selected} onClick={onSelect} />
          <SidebarItem label="QZSS L6" icon={<IconSatellite size={14} />} section="download-qzss" active={selected} onClick={onSelect} />
          <SidebarItem
            label="Credentials"
            icon={<IconKey size={14} />}
            section="credentials"
            active={selected}
            onClick={onSelect}
            status={<CredentialsStatus credentials={credentials} />}
          />
        </SidebarGroup>
        <SidebarGroup label="AI" icon={<IconSparkles size={12} />}>
          <SidebarItem
            label="AI Settings"
            icon={<IconSettings size={14} />}
            section="ai-settings"
            active={selected}
            onClick={onSelect}
            status={aiConfigured ? <SetIcon label="API key set" /> : <UnsetIcon label="No API key set" />}
          />
        </SidebarGroup>
      </Stack>
    </ScrollArea>
  );
}
