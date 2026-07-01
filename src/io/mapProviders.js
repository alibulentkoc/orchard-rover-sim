// src/io/mapProviders.js
// Registry of XYZ raster tile sources for the "From map" picker.
//
// A template encodes the tile-coordinate order directly with {x} {y} {z}
// placeholders (ArcGIS servers use z/y/x; OSM uses z/x/y), so the same string
// works for both the live Leaflet layer and the manual capture stitcher.
//
// Imagery here is used for on-screen viewing with attribution. Esri World
// Imagery is noncommercial-use-with-attribution; USGS NAIP is US-only public
// domain. For commercial or redistribution use, plug in a provider you are
// licensed for (e.g. a keyed Mapbox/MapTiler URL) via the "Custom" preset.

export const PROVIDERS = [
  {
    id: 'esri',
    label: 'Esri World Imagery (satellite)',
    template: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxZoom: 19,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    note: 'Global satellite. Noncommercial use with attribution.',
  },
  {
    id: 'usgs-naip',
    label: 'USGS Imagery (USA, public domain)',
    template: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    maxZoom: 18,
    attribution: 'Imagery courtesy of the U.S. Geological Survey (public domain)',
    note: 'High-res aerial, United States only. Public domain.',
  },
  {
    id: 'osm',
    label: 'OpenStreetMap (street, not satellite)',
    template: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors',
    note: 'Street map only — useful for orientation, not orchard rows.',
  },
  {
    id: 'custom',
    label: 'Custom tile URL…',
    template: 'https://{s}.tile.provider.com/{z}/{x}/{y}.png?key=YOUR_KEY',
    maxZoom: 20,
    attribution: 'Custom source — you are responsible for its licence.',
    note: 'Paste any XYZ template (e.g. a keyed MapTiler/Mapbox URL).',
  },
];

export function providerById(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

// Fill a template's {x}/{y}/{z}/{s} placeholders.
export function tileUrl(template, x, y, z, sub = 'a') {
  return template
    .replace('{s}', sub)
    .replace('{x}', x)
    .replace('{y}', y)
    .replace('{z}', z);
}
