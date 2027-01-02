import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Box, Button, Checkbox, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconCurrentLocation, IconFile } from '@tabler/icons-react';
import { FONT_SIZE, MONO } from '../../../utils/typography';
import { PRIMARY_MIN_WIDTH } from '../../../utils/formLayout';
import { FileBrowserModal } from '../../FileBrowserModal';
import { fetchObservationPosition, type CorsStation } from './api';
import {
  byDistance, currentPosition, formatKm, isLocated, locationBlocked, parseDegrees, splitPair,
  type NearStation, type Position,
} from './nearby';
import { StationsMap } from './StationsMap';

const SHOWN_STATIONS = 50;
const HEIGHT = 'clamp(240px, 52vh, 560px)';

interface NearbyProps {
  stations: CorsStation[];
  /** IDs chosen in the form. Some may not be in the list. */
  value: string[];
  position: Position | null;
  onPosition: (position: Position | null) => void;
  onApply: (ids: string[]) => void;
}

const fieldText = (position: Position | null): [string, string] =>
  position ? [position.lat.toFixed(4), position.lon.toFixed(4)] : ['', ''];

function StationRow({ station: { id, name, detail, note }, km, checked, onToggle }: NearStation & {
  checked: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <Checkbox
      size="xs"
      checked={checked}
      onChange={() => onToggle(id)}
      styles={{ body: { alignItems: 'center' }, labelWrapper: { flex: 1, minWidth: 0 } }}
      label={(
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          <Text span size="xs" style={{ fontFamily: MONO }}>{id}</Text>
          <Text span size="xs" c="dimmed" truncate style={{ flex: 1, minWidth: 0 }}>
            {[name, detail, note].filter(Boolean).join('  ')}
          </Text>
          {km !== null && (
            <Text span size="xs" style={{ fontFamily: MONO, whiteSpace: 'nowrap' }}>{formatKm(km)}</Text>
          )}
        </Group>
      )}
    />
  );
}

function NearbyStations({ stations, value, position, onPosition, onApply, onClose, browsing, setBrowsing }: NearbyProps & {
  onClose: () => void;
  browsing: boolean;
  setBrowsing: (open: boolean) => void;
}) {
  const [chosen, setChosen] = useState(value);
  const [[lat, lon], setFields] = useState(() => fieldText(position));
  const [focus, setFocus] = useState(position);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [locating, setLocating] = useState(false);
  // An answer that comes after another position was given, or after the dialog
  // was closed, is dropped
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);

  const located = useMemo(() => stations.filter(isLocated), [stations]);
  const rows = useMemo((): NearStation[] => {
    const near = position ? byDistance(located, position) : [];
    const shown = near.filter(({ station }, i) => i < SHOWN_STATIONS || chosen.includes(station.id));
    const ids = new Set(shown.map(({ station }) => station.id));
    const byId = new Map(stations.map((s) => [s.id, s]));
    const unplaced = chosen.filter((id) => !ids.has(id)).map((id): NearStation => ({
      station: byId.get(id) ?? { id, name: '', detail: '', note: '', lat: null, lon: null, height: null },
      km: null,
    }));
    return [...unplaced, ...shown];
  }, [stations, located, position, chosen]);

  const toggle = useCallback((id: string) =>
    setChosen((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id])), []);

  const place = useCallback((next: Position, text: string | null, move: boolean) => {
    request.current += 1;
    setLocating(false);
    setFields(fieldText(next));
    setNote(text === null ? null : { text });
    onPosition(next);
    if (move) setFocus(next);
  }, [onPosition]);
  const pick = useCallback((next: Position) => place(next, null, false), [place]);

  const enter = (texts: [string, string]) => {
    if (texts.join() === fieldText(position).join()) return setNote((n) => (n?.error ? null : n));
    if (texts.every((t) => !t.trim())) {
      request.current += 1;
      setNote(null);
      return onPosition(null);
    }
    if (texts.some((t) => !t.trim())) return; // the other field is next
    const [a, b] = [parseDegrees(texts[0], 90), parseDegrees(texts[1], 180)];
    if (a === null || b === null) {
      return setNote({ text: 'Enter the position in decimal degrees, such as 35.68 and 139.77.', error: true });
    }
    place({ lat: a, lon: b }, null, true);
  };

  const ask = async (answer: Promise<Position>, describe: (p: Position) => string) => {
    const mine = ++request.current;
    setNote(null);
    try {
      const found = await answer;
      if (mine === request.current) place(found, describe(found), true);
    } catch (e) {
      if (mine === request.current) setNote({ text: e instanceof Error ? e.message : String(e), error: true });
    } finally {
      if (mine === request.current) setLocating(false);
    }
  };
  const locate = () => {
    setLocating(true);
    ask(currentPosition(), ({ accuracy = 0 }) =>
      `Your browser's estimate, to about ${accuracy < 1000 ? `${Math.round(accuracy)} m` : formatKm(accuracy / 1000)}.`);
  };
  const readFile = (path: string) => {
    setBrowsing(false);
    setLocating(false);
    ask(fetchObservationPosition(path), () => `From ${path.split('/').pop()}.`);
  };

  const field = (label: string, text: string, set: (t: string) => [string, string]) => ({
    'aria-label': label,
    placeholder: label,
    value: text,
    w: 110,
    styles: { input: { fontFamily: MONO } },
    onChange: (e: { currentTarget: { value: string } }) => setFields(set(e.currentTarget.value)),
    onBlur: () => enter([lat, lon]),
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') enter([lat, lon]); },
    onPaste: (e: ClipboardEvent) => {
      const pair = splitPair(e.clipboardData.getData('text'));
      if (!pair) return;
      e.preventDefault();
      setFields(pair);
      enter(pair);
    },
  });

  const blocked = locationBlocked();
  return (
    <Stack gap="sm">
      <Stack gap={4}>
        <Group gap={8}>
          <Text c="dimmed" style={{ fontSize: FONT_SIZE.label }}>Position</Text>
          <TextInput {...field('Latitude', lat, (t) => [t, lon])} />
          <TextInput {...field('Longitude', lon, (t) => [lat, t])} />
          <Button
            size="xs" variant="default" leftSection={<IconCurrentLocation size={14} />}
            onClick={locate} loading={locating} disabled={blocked !== null}
          >
            Use current location
          </Button>
          <Button
            size="xs" variant="default" leftSection={<IconFile size={14} />}
            onClick={() => setBrowsing(true)}
          >
            From observation file
          </Button>
        </Group>
        <Text size="xs" c={note?.error ? 'var(--status-error)' : 'dimmed'} role="status">
          {note?.text ?? (blocked && `Current location: ${blocked}`)
            ?? 'Click the map to set the position, or a station to choose it.'}
        </Text>
      </Stack>

      <Box style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {/* zIndex keeps Leaflet's own layers below the file browser */}
        <Box style={{ flex: '3 1 380px', minWidth: 0, height: HEIGHT, position: 'relative', zIndex: 0 }}>
          <StationsMap
            stations={located} selected={chosen} position={position} focus={focus}
            onToggle={toggle} onPick={pick}
          />
        </Box>
        <Box style={{ flex: '2 1 280px', minWidth: 0, height: HEIGHT, overflowY: 'auto' }}>
          <Stack gap={8} role="group" aria-label="Stations by distance" pr="xs">
            {rows.map((row) => (
              <StationRow key={row.station.id} {...row} checked={chosen.includes(row.station.id)} onToggle={toggle} />
            ))}
            {!position && <Text size="xs" c="dimmed">Set a position to list the nearest stations.</Text>}
          </Stack>
        </Box>
      </Box>

      <Group justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed" truncate style={{ minWidth: 0 }}>
          {chosen.length} {chosen.length === 1 ? 'station' : 'stations'} chosen{chosen.length > 0 && ': '}
          <span style={{ fontFamily: MONO }}>{chosen.join(', ')}</span>
        </Text>
        <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
          <Button size="xs" variant="default" onClick={onClose}>Cancel</Button>
          <Button size="xs" miw={PRIMARY_MIN_WIDTH} onClick={() => { onApply(chosen); onClose(); }}>Apply</Button>
        </Group>
      </Group>

      <FileBrowserModal
        opened={browsing}
        onClose={() => setBrowsing(false)}
        onSelect={readFile}
        title="Select an observation file"
      />
    </Stack>
  );
}

/** Choose stations of a network by distance, in a list and on a map. */
export function NearbyStationsModal({ opened, network, onClose, ...content }: NearbyProps & {
  opened: boolean;
  network: string;
  onClose: () => void;
}) {
  const [browsing, setBrowsing] = useState(false);
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={`Nearby stations: ${network}`}
      size="min(1100px, 95vw)"
      // Escape closes the file browser only
      closeOnEscape={!browsing}
      styles={{ title: { fontSize: FONT_SIZE.title, fontWeight: 600 } }}
    >
      <NearbyStations {...content} onClose={onClose} browsing={browsing} setBrowsing={setBrowsing} />
    </Modal>
  );
}
