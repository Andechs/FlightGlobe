import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { feature } from 'topojson-client';
import type { MultiPolygon, Polygon, FeatureCollection } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';
import { unwrapPolygons } from './geo';

export type BasemapId = 'satellite' | 'streets';

const STREETS_URL = 'https://tiles.openfreemap.org/styles/liberty';
const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
// Sentinel-2 cloudless: Auflösung 10 m pro Pixel, nur für nichtkommerzielle Nutzung.
const SATELLITE_TILES =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
const SATELLITE_ATTRIBUTION =
  '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)';

let streets: Promise<StyleSpecification> | undefined;

function loadStreets(): Promise<StyleSpecification> {
  streets ??= fetch(STREETS_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`Kartenstil: HTTP ${response.status}`);
      return response.json() as Promise<StyleSpecification>;
    })
    .catch((error: unknown) => {
      streets = undefined; // beim nächsten Umschalten erneut versuchen
      throw error;
    });
  return streets;
}

/** Länder, Orte und Gewässer auf Deutsch, sofern OpenStreetMap einen deutschen Namen kennt. */
function germanLabels(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== 'symbol' || !['place', 'water_name'].includes(layer['source-layer'] ?? '')) return layer;
  return {
    ...layer,
    layout: {
      ...layer.layout,
      'text-field': ['coalesce', ['get', 'name:de'], ['get', 'name:latin'], ['get', 'name']],
    },
  };
}

function asSatelliteOverlay(layer: LayerSpecification): LayerSpecification[] {
  if (layer.type === 'line' && layer['source-layer'] === 'boundary') {
    return [{ ...layer, paint: { ...layer.paint, 'line-color': '#ffffff', 'line-opacity': 0.45 } }];
  }
  if (layer.type === 'symbol' && layer['source-layer'] === 'place') {
    const label = germanLabels(layer) as typeof layer;
    return [{
      ...label,
      paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.75)', 'text-halo-width': 1.2 },
    }];
  }
  return [];
}

/** Mitgelieferte Umrisse: sofort sichtbar und Rückfallebene ohne Kartendienst. */
function outlineStyle(): StyleSpecification {
  const topology = world as unknown as Topology<{ countries: GeometryCollection }>;
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      outline: {
        type: 'geojson',
        data: unwrapPolygons(
          feature(topology, topology.objects.countries) as FeatureCollection<Polygon | MultiPolygon>,
        ),
        attribution: 'Natural Earth',
      },
    },
    layers: [
      { id: 'outline-sea', type: 'background', paint: { 'background-color': '#0b2a4a' } },
      { id: 'outline-land', type: 'fill', source: 'outline', paint: { 'fill-color': '#3f5f4a' } },
      { id: 'outline-border', type: 'line', source: 'outline', paint: { 'line-color': '#8fa99a', 'line-width': 0.6 } },
    ],
  };
}

export interface Basemap {
  style: StyleSpecification;
  /** false, wenn der Kartendienst nicht erreichbar war und Teile fehlen. */
  complete: boolean;
}

export async function loadBasemap(id: BasemapId): Promise<Basemap> {
  const outline = outlineStyle();
  const loaded = await loadStreets().catch((error: unknown) => {
    console.warn('OpenFreeMap nicht erreichbar', error);
    return undefined;
  });

  if (id === 'streets') {
    if (!loaded) return { style: outline, complete: false };
    return { style: { ...loaded, layers: loaded.layers.map(germanLabels) }, complete: true };
  }

  return {
    complete: loaded !== undefined,
    style: {
      ...outline,
      glyphs: loaded?.glyphs ?? GLYPHS_URL,
      ...(loaded?.sprite ? { sprite: loaded.sprite } : {}),
      sources: {
        ...loaded?.sources,
        ...outline.sources,
        satellite: {
          type: 'raster',
          tiles: [SATELLITE_TILES],
          tileSize: 256,
          maxzoom: 14,
          attribution: SATELLITE_ATTRIBUTION,
        },
      },
      layers: [
        ...outline.layers,
        { id: 'satellite', type: 'raster', source: 'satellite' },
        ...(loaded?.layers.flatMap(asSatelliteOverlay) ?? []),
      ],
    },
  };
}
