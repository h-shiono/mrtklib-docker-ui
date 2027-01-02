import { useMemo, useState } from 'react';
import { Anchor, Button, Group, TagsInput, Text, type ComboboxParsedItem, type OptionsFilter } from '@mantine/core';
import { IconMapPin } from '@tabler/icons-react';
import { FormRow } from '../../common/FormRow';
import { MONO } from '../../../utils/typography';
import type { CorsStation } from './api';
import { resolveStation, searchStations } from './stations';

const SHOWN_OPTIONS = 50;

/** Stations of a network, found by ID or name. An ID can also be typed in full,
 *  so a list that could not be read does not stop a download. */
export function StationsInput({ idLength, stations, error, onRetry, value, onChange, onFindNearby }: {
  idLength: number;
  /** `null` while the list is being read, or if that failed. */
  stations: CorsStation[] | null;
  error: string | null;
  onRetry: () => void;
  value: string[];
  onChange: (ids: string[]) => void;
  onFindNearby: () => void;
}) {
  const [search, setSearch] = useState('');
  const [unknown, setUnknown] = useState<string | null>(null);
  const list = useMemo(() => stations ?? [], [stations]);
  const byId = useMemo(() => new Map(list.map((s) => [s.id, s])), [list]);
  const ids = useMemo(() => list.map((s) => s.id), [list]);

  const filter: OptionsFilter = ({ search: text, limit }) =>
    searchStations(list, text)
      .filter((s) => !value.includes(s.id))
      .slice(0, limit)
      .map((s): ComboboxParsedItem => ({ value: s.id, label: s.id }));

  const handleChange = (tags: string[]) => {
    const resolved = tags.map((tag) => (value.includes(tag) ? tag : resolveStation(list, tag, idLength)));
    setUnknown(tags.find((_, i) => resolved[i] === null) ?? null);
    onChange([...new Set(resolved.filter((id) => id !== null))]);
  };

  const loading = !stations && !error;
  let note = null;
  if (unknown && loading) {
    note = <>{`The station list is still being read. Enter all ${idLength} characters, or search "${unknown}" again in a moment.`}</>;
  } else if (unknown) {
    note = <>{`"${unknown}" is not one station. Choose it from the list or enter all ${idLength} characters.`}</>;
  } else if (error) {
    note = (
      <>
        {error}. Enter station IDs in full, or{' '}
        <Anchor component="button" type="button" size="xs" onClick={onRetry}>try again</Anchor>.
      </>
    );
  }

  return (
    <FormRow
      label="Stations"
      align="flex-start"
      trailing={(
        <Button
          size="xs" variant="default" leftSection={<IconMapPin size={14} />}
          onClick={onFindNearby} disabled={!stations}
        >
          Find nearby
        </Button>
      )}
    >
      <TagsInput
        placeholder={loading ? 'Reading the station list…' : value.length ? undefined : 'Search by ID or name'}
        data={ids}
        filter={filter}
        limit={SHOWN_OPTIONS}
        maxDropdownHeight={260}
        selectFirstOptionOnChange
        value={value}
        onChange={handleChange}
        searchValue={search}
        onSearchChange={(text) => {
          setSearch(text);
          if (text) setUnknown(null);
        }}
        renderOption={({ option }) => (
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <Text span size="xs" style={{ fontFamily: MONO }}>{option.value}</Text>
            <Text span size="xs" opacity={0.7} truncate style={{ minWidth: 0 }}>
              {[byId.get(option.value)?.name, byId.get(option.value)?.detail, byId.get(option.value)?.note].filter(Boolean).join('  ')}
            </Text>
          </Group>
        )}
        clearable
        error={note}
        styles={{ pill: { fontFamily: MONO } }}
      />
    </FormRow>
  );
}
