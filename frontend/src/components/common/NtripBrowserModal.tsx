import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  ScrollArea,
  Stack,
  Table,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconInfoCircle, IconSearch } from '@tabler/icons-react';
import { readSourceTable, type Caster, type Mountpoint } from '../../api/ntrip';
import {
  authenticationLabel,
  searchMountpoints,
  sortMountpoints,
  type Sort,
  type SortKey,
} from '../../utils/sourceTable';
import { FONT_SIZE, MONO } from '../../utils/typography';

interface NtripBrowserModalProps {
  caster: Caster;
  /** The mountpoint in the form now; it is marked in the table. */
  current: string;
  /** The form asks for the password again, so it is not sent. */
  passwordMissing?: boolean;
  onSelect: (mountpoint: string) => void;
  onClose: () => void;
}

/** Rows put in the page at once; large casters have more than 1000. */
const MAX_ROWS = 200;

const head: CSSProperties = { fontSize: FONT_SIZE.label, whiteSpace: 'nowrap' };
const mono: CSSProperties = { fontFamily: MONO, whiteSpace: 'nowrap' };
const clipped: CSSProperties = {
  maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};

const COLUMNS: { label: string; sort?: SortKey }[] = [
  { label: 'Mountpoint', sort: 'mountpoint' },
  { label: 'Identifier', sort: 'identifier' },
  { label: 'Format', sort: 'format' },
  { label: 'Systems', sort: 'nav_system' },
  { label: 'Country', sort: 'country' },
  { label: 'Position' },
  { label: 'GGA' },
  { label: 'Sign-in' },
  { label: 'bit/s', sort: 'bitrate' },
];

/**
 * The mountpoints of a caster, from its source table (#301). Mount it to open
 * it: each opening asks the caster again.
 */
export function NtripBrowserModal({ caster, current, passwordMissing, onSelect, onClose }: NtripBrowserModalProps) {
  const [list, setList] = useState<Mountpoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort | null>(null); // null: the caster's order

  const { host, port, user, password } = caster;
  useEffect(() => {
    const abort = new AbortController();
    readSourceTable({ host, port, user, password }, abort.signal)
      .then(setList)
      .catch((e: unknown) => {
        if (!abort.signal.aborted) setError(e instanceof Error ? e.message : 'Could not read the source table');
      });
    return () => abort.abort();
  }, [host, port, user, password, attempt]);

  const found = useMemo(() => {
    const matches = searchMountpoints(list ?? [], query);
    return sort ? sortMountpoints(matches, sort) : matches;
  }, [list, query, sort]);

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };
  const toggleSort = (key: SortKey) =>
    setSort((s) => ({ key, descending: s?.key === key && !s.descending }));
  const select = (m: Mountpoint) => {
    onSelect(m.mountpoint);
    onClose();
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title={`Mountpoints of ${host}:${port}`}
      size="min(1100px, 95vw)"
      styles={{ title: { fontSize: FONT_SIZE.title, fontWeight: 600 } }}
    >
      {error ? (
        <Stack gap="xs">
          <Alert color="red" icon={<IconInfoCircle size={14} />} p="xs">
            <Text size="xs">{error}</Text>
            {passwordMissing && (
              <Text size="xs">The password was not sent: enter it again in the form.</Text>
            )}
          </Alert>
          <Group justify="flex-end">
            <Button size="xs" variant="default" onClick={retry}>Retry</Button>
          </Group>
        </Stack>
      ) : !list ? (
        <Stack align="center" py="xl">
          <Loader size="sm" aria-label="Reading the source table" />
        </Stack>
      ) : (
        <Stack gap="xs">
          <Group gap="xs" wrap="nowrap">
            <TextInput
              aria-label="Search mountpoints"
              placeholder="Name, format, system, country"
              leftSection={<IconSearch size={12} />}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              style={{ flex: 1, minWidth: 0 }}
              // The dialog takes the focus shortly after it opens: the attribute is
              // for a table that is there by then, autoFocus for one that comes later.
              data-autofocus
              autoFocus
            />
            <Text c="dimmed" role="status" style={{ fontSize: FONT_SIZE.label, whiteSpace: 'nowrap' }}>
              {found.length > MAX_ROWS
                ? `First ${MAX_ROWS} of ${found.length}: search to narrow`
                : `${found.length} of ${list.length}`}
            </Text>
          </Group>
          {found.length === 0 ? (
            <Text c="dimmed" ta="center" py="xl" style={{ fontSize: FONT_SIZE.label }}>
              {list.length ? 'No mountpoint matches.' : 'The caster lists no mountpoints.'}
            </Text>
          ) : (
            <ScrollArea h="55vh" type="auto">
              <Table stickyHeader highlightOnHover verticalSpacing={2} horizontalSpacing={6} style={{ fontSize: FONT_SIZE.label }}>
                <Table.Thead>
                  <Table.Tr>
                    {COLUMNS.map(({ label, sort: key }) => {
                      const active = key && sort?.key === key;
                      const Icon = sort?.descending ? IconChevronDown : IconChevronUp;
                      return (
                        <Table.Th
                          key={label}
                          style={head}
                          aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}
                        >
                          {key ? (
                            <UnstyledButton onClick={() => toggleSort(key)} style={{ fontSize: 'inherit', fontWeight: 'inherit' }}>
                              {label}{active && <Icon size={10} style={{ marginLeft: 2 }} />}
                            </UnstyledButton>
                          ) : label}
                        </Table.Th>
                      );
                    })}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {found.slice(0, MAX_ROWS).map((m, i) => (
                    // The row is for the mouse, the button in it for the keyboard.
                    // A caster may list a name twice, so the name is not a key.
                    <Table.Tr
                      key={`${i}:${m.mountpoint}`}
                      onClick={() => select(m)}
                      bg={m.mountpoint === current ? 'var(--mantine-color-blue-light)' : undefined}
                      style={{ cursor: 'pointer' }}
                    >
                      <Table.Td style={mono}>
                        <UnstyledButton
                          aria-current={m.mountpoint === current || undefined}
                          onClick={(e) => { e.stopPropagation(); select(m); }}
                          style={{ font: 'inherit' }}
                        >
                          {m.mountpoint}
                        </UnstyledButton>
                      </Table.Td>
                      <Table.Td style={clipped} title={m.identifier}>{m.identifier}</Table.Td>
                      <Table.Td style={clipped} title={m.format_details}>{m.format}</Table.Td>
                      <Table.Td style={clipped} title={m.nav_system}>{m.nav_system}</Table.Td>
                      <Table.Td>{m.country}</Table.Td>
                      <Table.Td style={mono}>
                        {m.lat !== null && m.lon !== null ? `${m.lat.toFixed(2)}, ${m.lon.toFixed(2)}` : ''}
                      </Table.Td>
                      <Table.Td>{m.nmea ? 'Needed' : ''}</Table.Td>
                      <Table.Td>{authenticationLabel(m.authentication)}</Table.Td>
                      <Table.Td style={mono}>{m.bitrate ?? ''}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          )}
        </Stack>
      )}
    </Modal>
  );
}
