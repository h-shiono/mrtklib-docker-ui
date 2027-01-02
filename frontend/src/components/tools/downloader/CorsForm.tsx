import { useCallback, useEffect, useState } from 'react';
import { Anchor, Checkbox, Select, Stack, Text, TextInput } from '@mantine/core';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import { fetchNetworks, fetchStations, MAX_FILES, type CorsNetwork, type CorsStation, type CredentialStatus } from './api';
import { CredentialsAlert, RangeRows, DestinationRow, DownloadRow, type RunDownload } from './formParts';
import { countDays, singleDay, type DownloadRange } from './range';
import { StationsInput } from './StationsInput';

/** GSI's network has its own backend: SFTP with an account, and no station list. */
const GEONET: CorsNetwork = {
  id: 'geonet',
  name: 'GEONET',
  region: 'Japan, from GSI',
  about: 'https://terras.gsi.go.jp/',
  first_year: 1994,
  // The daily file of a day is made at about 19:20 UTC of the next day
  days_ago: 2,
  terms: null,
  notice: null,
  delay_s: 0,
  max_files: MAX_FILES,
};

interface FormValues {
  range: DownloadRange;
  destDir: string;
  /** GEONET */
  station: string;
  /** The other networks */
  stations: string[];
  navigation: boolean;
}

const initialValues = ({ id, days_ago }: CorsNetwork): FormValues => ({
  range: singleDay(days_ago),
  destDir: id === GEONET.id ? '/workspace/downloads/gsi' : `/workspace/downloads/cors/${id}`,
  station: '',
  stations: [],
  navigation: true,
});

type StationList = { stations: CorsStation[] } | { error: string };

/** The station lists of the networks opened so far, each read once. */
function useStationLists(network: string) {
  const [lists, setLists] = useState<Record<string, StationList>>({});
  const load = useCallback((id: string) => fetchStations(id)
    .then((stations): StationList => ({ stations }))
    .catch((e): StationList => ({ error: e instanceof Error ? e.message : String(e) }))
    .then((list) => setLists((all) => ({ ...all, [id]: list }))), []);
  const loaded = network in lists;
  useEffect(() => {
    if (network !== GEONET.id && !loaded) load(network);
  }, [network, loaded, load]);
  const list = lists[network];
  return {
    stations: list && 'stations' in list ? list.stations : null,
    error: list && 'error' in list ? list.error : null,
    retry: () => { load(network); },
  };
}

/** Reference stations: observations of one network at a time. What was entered
 *  for a network stays while another one is open. */
export function CorsForm({ run, credential, onOpenCredentials }: {
  run: RunDownload;
  /** Of GSI */
  credential: CredentialStatus | undefined;
  onOpenCredentials: () => void;
}) {
  const [networks, setNetworks] = useState([GEONET]);
  const [selected, setSelected] = useState(GEONET.id);
  const [values, setValues] = useState<Record<string, FormValues>>({});
  const { stations, error, retry } = useStationLists(selected);

  const loadNetworks = useCallback(() => {
    fetchNetworks()
      .then((found) => setNetworks([GEONET, ...found].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => {}); // asked again when the list is opened
  }, []);
  useEffect(loadNetworks, [loadNetworks]);

  const network = networks.find((n) => n.id === selected) ?? GEONET;
  const isGeonet = network.id === GEONET.id;
  const form = values[network.id] ?? initialValues(network);
  const change = (patch: Partial<FormValues>) =>
    setValues((all) => ({ ...all, [network.id]: { ...(all[network.id] ?? initialValues(network)), ...patch } }));

  const { range } = form;
  const body = { start: range.start.day, end: range.end.day, dest_dir: form.destDir };
  // GEONET: observations and navigation data. Before a station is chosen, count one.
  const filesPerDay = isGeonet ? 2 : Math.max(form.stations.length, 1) + (form.navigation ? 1 : 0);

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <SectionHeader title="Daily observations, 30 s" />
        <FormRow label="Network">
          <Select
            data={networks.map((n) => ({ value: n.id, label: n.name }))}
            value={network.id}
            allowDeselect={false}
            onChange={(id) => setSelected(id ?? GEONET.id)}
            onDropdownOpen={() => { if (networks.length === 1) loadNetworks(); }}
          />
        </FormRow>
        <FormRow label="">
          <Text size="xs" c="dimmed">
            {network.region}.{' '}
            <Anchor href={network.terms ?? network.about} target="_blank" rel="noreferrer" size="xs">
              {network.terms ? 'Terms and conditions' : 'About the network'}
            </Anchor>
            {network.notice && <><br />{network.notice}</>}
            {network.delay_s > 0 && <> The archive is asked for one file every {network.delay_s} s.</>}
          </Text>
        </FormRow>
        {isGeonet ? (
          <FormRow label="Station (4 characters)">
            <TextInput
              placeholder="e.g. 0200"
              value={form.station}
              onChange={(e) => change({ station: e.currentTarget.value })}
              maxLength={4}
            />
          </FormRow>
        ) : (
          <StationsInput
            key={network.id}
            stations={stations}
            error={error}
            onRetry={retry}
            value={form.stations}
            onChange={(ids) => change({ stations: ids })}
          />
        )}
        <RangeRows value={range} minYear={network.first_year} onChange={(r) => change({ range: r })} />
        {!isGeonet && (
          <FormRow label="Navigation data">
            <Checkbox
              size="xs"
              label="Broadcast ephemerides of the day, from BKG"
              checked={form.navigation}
              onChange={(e) => change({ navigation: e.currentTarget.checked })}
            />
          </FormRow>
        )}
        <DestinationRow value={form.destDir} onChange={(destDir) => change({ destDir })} />
      </Stack>

      {isGeonet && credential?.configured === false && (
        <CredentialsAlert account="a GSI SFTP account" onOpen={onOpenCredentials} />
      )}

      <DownloadRow
        count={countDays(range) * filesPerDay}
        max={network.max_files}
        run={run}
        {...(isGeonet ? {
          disabled: !credential?.configured || form.station.length < 4,
          request: { path: '/gsi/cors', body: { ...body, station: form.station } },
        } : {
          disabled: form.stations.length === 0,
          request: {
            path: '/cors',
            body: { ...body, network: network.id, stations: form.stations, navigation: form.navigation },
          },
        })}
      />
    </Stack>
  );
}
