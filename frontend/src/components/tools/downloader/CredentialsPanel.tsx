import { useState } from 'react';
import { Button, Code, Group, Loader, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import { StatusBadge } from '../../common/StatusBadge';
import { API_BASE, errorDetail, type CredentialsMap, type CredentialService, type CredentialStatus } from './api';

const SERVICES: { id: CredentialService; name: string; usedBy: string; env: string }[] = [
  { id: 'gsi', name: 'GSI SFTP (GEONET)', usedBy: 'CORS Stations', env: 'GSI_FTP_USER' },
  { id: 'earthdata', name: 'NASA Earthdata', usedBy: 'IGS Products', env: 'EARTHDATA_USER' },
];

function ServiceSection({ id, name, usedBy, env, status, onChanged }: (typeof SERVICES)[number] & {
  status: CredentialStatus;
  onChanged: () => Promise<void>;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);

  const send = async (action: 'save' | 'delete', init: RequestInit) => {
    setBusy(action);
    try {
      const resp = await fetch(`${API_BASE}/credentials/${id}`, init);
      if (!resp.ok) {
        notifications.show({ title: `Failed to ${action}`, message: await errorDetail(resp), color: 'red' });
        return;
      }
      setUsername('');
      setPassword('');
      notifications.show({
        title: action === 'save' ? 'Saved' : 'Deleted',
        message: `${name} credentials ${action === 'save' ? 'saved' : 'deleted'}.`,
        color: 'green',
      });
      await onChanged();
    } catch (e) {
      notifications.show({ title: 'Network error', message: String(e), color: 'red' });
    } finally {
      setBusy(null);
    }
  };

  const handleSave = () => send('save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  const external = status.source === 'netrc' || status.source === 'env';
  const deleteButton = status.stored && (
    <Button
      size="xs"
      variant="light"
      color="red"
      onClick={() => send('delete', { method: 'DELETE' })}
      loading={busy === 'delete'}
    >
      Delete saved
    </Button>
  );

  return (
    <Stack gap={6} component="section" aria-label={name}>
      <SectionHeader
        title={name}
        help={<StatusBadge tone={status.configured ? 'ok' : 'off'}>{status.configured ? 'Set' : 'Not set'}</StatusBadge>}
      />
      <Text size="xs" c="dimmed">Used by {usedBy}.</Text>
      {external ? (
        <>
          <Text size="xs">
            {status.source === 'netrc'
              ? <>In use from <Code>.netrc</Code>.</>
              : <>In use from the environment variables (<Code>{env}</Code>).</>}
            {' '}This takes priority over credentials saved here, so change it there.
            {status.stored && ' The saved ones are not used.'}
          </Text>
          {deleteButton && <Group justify="flex-end">{deleteButton}</Group>}
        </>
      ) : (
        <>
          <FormRow label="Username">
            <TextInput
              autoComplete="off"
              placeholder={status.stored ? '(saved, enter a new one to replace)' : undefined}
              value={username}
              onChange={(e) => setUsername(e.currentTarget.value)}
            />
          </FormRow>
          <FormRow label="Password">
            <PasswordInput
              autoComplete="new-password"
              placeholder={status.stored ? '(saved, enter a new one to replace)' : undefined}
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
            />
          </FormRow>
          <Group justify="flex-end" gap="xs">
            {deleteButton}
            <Button size="xs" onClick={handleSave} loading={busy === 'save'} disabled={!username || !password}>
              {status.stored ? 'Replace' : 'Save'}
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
}

/** Accounts of the download sources. */
export function CredentialsPanel({ credentials, onChanged }: {
  credentials: CredentialsMap | null;
  onChanged: () => Promise<void>;
}) {
  if (!credentials) return <Loader size="sm" aria-label="Loading credential status" />;
  return (
    <Stack gap="lg" style={{ maxWidth: 560 }}>
      {SERVICES.map((service) => (
        <ServiceSection key={service.id} {...service} status={credentials[service.id]} onChanged={onChanged} />
      ))}
      <Text size="xs" c="dimmed">
        Saved in <Code>/workspace/.credentials.toml</Code>, not encrypted. Sent to the service they belong to only.
      </Text>
    </Stack>
  );
}
