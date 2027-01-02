import { memo, useEffect } from 'react';
import { Circle, CircleMarker, MapContainer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { useMantineTheme } from '@mantine/core';
import { latLngBounds } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { FONT_SIZE } from '../../../utils/typography';
import { BaseTiles } from '../../viewer/BaseTiles';
import { byDistance, type LocatedStation, type Position } from './nearby';

const NEAR_SHOWN = 8;

/** Shows `focus` with the stations next to it, or all stations without it. */
function View({ stations, focus }: { stations: LocatedStation[]; focus: Position | null }) {
  const map = useMap();
  useEffect(() => {
    const near = focus ? byDistance(stations, focus).slice(0, NEAR_SHOWN).map((n) => n.station) : stations;
    const points = focus ? [focus, ...near] : near;
    if (points.length === 0) return;
    map.fitBounds(latLngBounds(points.map((p) => [p.lat, p.lon])), { padding: [24, 24], maxZoom: 12 });
  }, [map, stations, focus]);
  return null;
}

function ClickListener({ onPick }: { onPick: (position: Position) => void }) {
  useMapEvents({
    click: ({ latlng }) => {
      const { lat, lng } = latlng.wrap(); // another copy of the world
      onPick({ lat, lon: lng });
    },
  });
  return null;
}

const StationMarker = memo(function StationMarker({ station, selected, color, onToggle }: {
  station: LocatedStation;
  selected: boolean;
  color: string;
  onToggle: (id: string) => void;
}) {
  return (
    <CircleMarker
      center={[station.lat, station.lon]}
      radius={selected ? 7 : 5}
      // Otherwise the click also moves the position
      bubblingMouseEvents={false}
      pathOptions={{
        color: selected ? '#FFFFFF' : color,
        weight: selected ? 2 : 1.5,
        fillColor: selected ? color : '#FFFFFF',
        fillOpacity: selected ? 1 : 0.7,
      }}
      eventHandlers={{ click: () => onToggle(station.id) }}
    >
      <Tooltip>
        <span style={{ fontSize: FONT_SIZE.label }}>
          <b>{station.id}</b> {station.name}
        </span>
      </Tooltip>
    </CircleMarker>
  );
});

/** Stations to choose from, and the position to measure from: a click on a
 *  station chooses it, a click elsewhere moves the position. */
export function StationsMap({ stations, selected, position, focus, onToggle, onPick }: {
  stations: LocatedStation[];
  selected: string[];
  position: Position | null;
  /** The map moves here when it changes. */
  focus: Position | null;
  onToggle: (id: string) => void;
  onPick: (position: Position) => void;
}) {
  const { colors } = useMantineTheme();
  const red = colors.red[6];
  const chosen = new Set(selected);
  return (
    <MapContainer center={[20, 0]} zoom={1} preferCanvas style={{ height: '100%', width: '100%' }}>
      <BaseTiles />
      <View stations={stations} focus={focus} />
      <ClickListener onPick={onPick} />
      {stations.map((s) => (
        <StationMarker key={s.id} station={s} selected={chosen.has(s.id)} color={colors.blue[6]} onToggle={onToggle} />
      ))}
      {position && (
        <>
          {position.accuracy !== undefined && (
            <Circle
              center={[position.lat, position.lon]}
              radius={position.accuracy}
              interactive={false}
              pathOptions={{ color: red, weight: 1, fillOpacity: 0.08 }}
            />
          )}
          <CircleMarker
            center={[position.lat, position.lon]}
            radius={10}
            interactive={false}
            pathOptions={{ color: red, weight: 3, fill: false }}
          />
          <CircleMarker
            center={[position.lat, position.lon]}
            radius={2}
            interactive={false}
            pathOptions={{ color: red, weight: 2, fillOpacity: 1 }}
          />
        </>
      )}
    </MapContainer>
  );
}
