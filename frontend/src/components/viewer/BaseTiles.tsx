import { TileLayer } from 'react-leaflet';
import { useMantineColorScheme } from '@mantine/core';

// OpenStreetMap tiles in both themes. Dark mode darkens them with a CSS
// filter on the tile layer (.mrtk-tiles-dark in index.css) instead of a
// dark tile service: CARTO's dark_all now answers keyless requests with an
// "API KEY REQUIRED" image, and this app ships without third-party keys.
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** The background map of every Leaflet map. */
export function BaseTiles() {
  const isDark = useMantineColorScheme().colorScheme === 'dark';
  return (
    <TileLayer
      // className is fixed when Leaflet creates the layer; remount on theme change.
      key={isDark ? 'dark' : 'light'}
      attribution={TILE_ATTRIBUTION}
      url={TILE_URL}
      className={isDark ? 'mrtk-tiles-dark' : undefined}
    />
  );
}
