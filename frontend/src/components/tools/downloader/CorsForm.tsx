import { useCallback, useEffect, useState } from 'react';
import { Anchor, Checkbox, Select, Stack, Text } from '@mantine/core';
import { FormRow } from '../../common/FormRow';
import { SectionHeader } from '../../common/SectionHeader';
import { fetchNetworks, fetchStations, type CorsNetwork, type CorsStation, type CredentialsMap } from './api';
import { CredentialsAlert, RangeRows, DestinationRow, DownloadRow, type RunDownload } from './formParts';
import { countDays, singleDay, type DownloadRange } from './range';
import type { Position } from './nearby';
import { NearbyStationsModal } from './NearbyStationsModal';
import { StationsInput } from './StationsInput';

const DEFAULT_NETWORK = 'geonet';

const ACCOUNTS = { gsi: 'a GSI SFTP account' };

interface FormValues {
  range: DownloadRange;
  destDir: string;
  stations: string[];
  navigation: boolean;
}

const initialValues = ({ id, days_ago }: CorsNetwork): FormValues => ({
  range: singleDay(days_ago),
  destDir: `/workspace/downloads/cors/${id}`,
  stations: [],
  navigation: true,
});

/** As NetworkInfo.files_per_day in services/cors_networks.py. */
function filesPerDay(network: CorsNetwork, stations: number, navigation: boolean): number {
  if (!navigation) return stations;
  return network.station_navigation ? stations * 2 : stations + 1;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function useNetworks() {
  const [networks, setNetworks] = useState<CorsNetwork[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    fetchNetworks()
      .then((found) => {
        setNetworks(found.sort((a, b) => a.name.localeCompare(b.name)));
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);
  return { networks, error, retry: load };
}

type StationList = { stations: CorsStation[] } | { error: string };

/** The station lists of the networks opened so far, each read once. */
function useStationLists() {
  const [lists, setLists] = useState<Record<string, StationList>>({});
  const load = useCallback((id: string) => {
    fetchStations(id)
      .then((stations): StationList => ({ stations }))
      .catch((e): StationList => ({ error: errorText(e) }))
      .then((list) => setLists((all) => ({ ...all, [id]: list })));
  }, []);
  return { lists, load };
}

/** Reference stations: observations of one network at a time. What was entered
 *  for a network stays while another one is open. */
export function CorsForm({ run, shown, credentials, onOpenCredentials }: {
  run: RunDownload;
  /** The form stays mounted while another one is open. */
  shown: boolean;
  credentials: CredentialsMap | null;
  onOpenCredentials: () => void;
}) {
  const { networks, error, retry } = useNetworks();
  const [selected, setSelected] = useState(DEFAULT_NETWORK);
  const [values, setValues] = useState<Record<string, FormValues>>({});
  const { lists, load } = useStationLists();
  const [nearbyOpen, setNearbyOpen] = useState(false);
  // The same for every network. In memory only: it may be where the user is
  const [position, setPosition] = useState<Position | null>(null);

  const network = networks?.find((n) => n.id === selected) ?? networks?.[0];
  const networkId = network?.id;
  const loaded = networkId !== undefined && networkId in lists;
  // Reading the list connects to the network's own server: only for one in use
  useEffect(() => {
    if (shown && networkId !== undefined && !loaded) load(networkId);
  }, [shown, networkId, loaded, load]);

  if (!network) {
    return (
      <Stack gap={6}>
        <SectionHeader title="Daily observations, 30 s" />
        <Text size="xs" c="dimmed">
          {error ? (
            <>
              Could not read the networks: {error}.{' '}
              <Anchor component="button" type="button" size="xs" onClick={retry}>Try again</Anchor>
            </>
          ) : 'Reading the networks…'}
        </Text>
      </Stack>
    );
  }

  const list = lists[network.id];
  const known = list && 'stations' in list ? list.stations : null;
  const form = values[network.id] ?? initialValues(network);
  const change = (patch: Partial<FormValues>) =>
    setValues((all) => ({ ...all, [network.id]: { ...(all[network.id] ?? initialValues(network)), ...patch } }));
  const { range, stations, navigation } = form;
  const credential = network.account ? credentials?.[network.account] : undefined;

  return (
    <Stack gap="sm">
      <Stack gap={6}>
        <SectionHeader title="Daily observations, 30 s" />
        <FormRow label="Network">
          <Select
            data={networks!.map((n) => ({ value: n.id, label: n.name }))}
            value={network.id}
            allowDeselect={false}
            onChange={(id) => setSelected(id ?? network.id)}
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
        <StationsInput
          key={network.id}
          idLength={network.id_length}
          stations={known}
          error={list && 'error' in list ? list.error : null}
          onRetry={() => load(network.id)}
          value={stations}
          onChange={(ids) => change({ stations: ids })}
          onFindNearby={() => setNearbyOpen(true)}
        />
        <RangeRows value={range} minYear={network.first_year} onChange={(r) => change({ range: r })} />
        <FormRow label="Navigation data">
          <Checkbox
            size="xs"
            label={network.station_navigation
              ? 'Broadcast ephemerides from each station'
              : 'Broadcast ephemerides of the day, from BKG'}
            checked={navigation}
            onChange={(e) => change({ navigation: e.currentTarget.checked })}
          />
        </FormRow>
        <DestinationRow value={form.destDir} onChange={(destDir) => change({ destDir })} />
      </Stack>

      {network.account && credential?.configured === false && (
        <CredentialsAlert account={ACCOUNTS[network.account]} onOpen={onOpenCredentials} />
      )}

      <DownloadRow
        // Before a station is chosen, count one
        count={countDays(range) * filesPerDay(network, Math.max(stations.length, 1), navigation)}
        max={network.max_files}
        run={run}
        disabled={stations.length === 0 || (network.account !== null && !credential?.configured)}
        request={{
          path: '/cors',
          body: {
            network: network.id, stations, navigation,
            start: range.start.day, end: range.end.day, dest_dir: form.destDir,
          },
        }}
      />

      {known && (
        <NearbyStationsModal
          opened={nearbyOpen}
          onClose={() => setNearbyOpen(false)}
          network={network.name}
          stations={known}
          value={stations}
          position={position}
          onPosition={setPosition}
          onApply={(ids) => change({ stations: ids })}
        />
      )}
    </Stack>
  );
}
