// src/ui/mapPicker.js
// The "From map" modal: shows a real satellite map (Leaflet + a raster tile
// provider), lets the operator search for a place, optionally trace the orchard
// boundary, then captures the visible extent as a pre-calibrated background.
//
// Leaflet is loaded from a CDN in index.html and exposed as the global `L`.

import { PROVIDERS, providerById } from '../io/mapProviders.js';
import { captureBackground, geoToImagePixel } from '../io/mapCapture.js';

let map = null;
let tileLayer = null;
let boundaryPts = [];      // [L.LatLng]
let boundaryLine = null;   // L.polygon
let vertexMarkers = [];
let drawing = false;
let onCaptureCb = null;

const $ = (id) => document.getElementById(id);

// ---- load Leaflet on demand (with CDN fallbacks) ----------------------------

const LEAFLET_CSS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
];
const LEAFLET_JS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
];

function injectCss(href) {
  return new Promise((resolve) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.onload = resolve;
    l.onerror = resolve; // best effort; map still works with default styling
    document.head.appendChild(l);
  });
}

function injectScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.appendChild(s);
  });
}

let leafletPromise = null;
function ensureLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletPromise) return leafletPromise;
  leafletPromise = (async () => {
    await injectCss(LEAFLET_CSS[0]).catch(() => {});
    let lastErr;
    for (const src of LEAFLET_JS) {
      try {
        await injectScript(src);
        if (window.L) return;
      } catch (e) { lastErr = e; }
    }
    if (!window.L) throw (lastErr || new Error('Leaflet unavailable'));
  })();
  return leafletPromise;
}

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}

// Build the modal DOM once, into #map-modal.
function buildModal() {
  const root = $('map-modal');
  if (root.dataset.built) return root;
  root.dataset.built = '1';

  const panel = el('div', 'mp-panel');

  const head = el('div', 'mp-head');
  head.appendChild(el('span', 'mp-title', 'Pick your orchard from the map'));
  const close = el('button', 'control', 'Close');
  close.id = 'mp-close';
  head.appendChild(close);
  panel.appendChild(head);

  const bar = el('div', 'mp-bar');
  bar.innerHTML = `
    <input id="mp-search" class="control" type="text"
           placeholder="Search a place or address, then Enter" />
    <button id="mp-search-btn" class="control">Search</button>
    <button id="mp-locate" class="control" title="Centre on my location">Locate me</button>
    <select id="mp-provider" class="control"></select>
  `;
  panel.appendChild(bar);

  const urlRow = el('div', 'mp-bar');
  urlRow.innerHTML = `
    <input id="mp-url" class="control mp-url" type="text" spellcheck="false"
           title="XYZ tile URL template with {z}/{x}/{y}" />
  `;
  panel.appendChild(urlRow);

  const results = el('div', 'mp-results');
  results.id = 'mp-results';
  panel.appendChild(results);

  const mapDiv = el('div', 'mp-map');
  mapDiv.id = 'mp-map';
  panel.appendChild(mapDiv);

  const foot = el('div', 'mp-foot');
  foot.innerHTML = `
    <div class="mp-foot-left">
      <button id="mp-draw" class="control">Draw boundary</button>
      <button id="mp-undo" class="control" disabled>Undo point</button>
      <button id="mp-clear" class="control" disabled>Clear</button>
      <span id="mp-hint" class="mp-hint">Pan/zoom to your orchard. Optionally trace its border.</span>
    </div>
    <button id="mp-capture" class="control primary">Use this area →</button>
  `;
  panel.appendChild(foot);

  const attrib = el('div', 'mp-attrib', '');
  attrib.id = 'mp-attrib';
  panel.appendChild(attrib);

  root.appendChild(panel);

  // provider select
  const sel = $('mp-provider');
  for (const p of PROVIDERS) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.label;
    sel.appendChild(o);
  }
  sel.value = 'esri';
  applyProvider('esri');

  // wiring
  close.addEventListener('click', closeMapPicker);
  root.addEventListener('click', (e) => { if (e.target === root) closeMapPicker(); });
  sel.addEventListener('change', () => applyProvider(sel.value));
  $('mp-url').addEventListener('change', () => refreshTileLayer());
  $('mp-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  $('mp-search-btn').addEventListener('click', doSearch);
  $('mp-locate').addEventListener('click', locateMe);
  $('mp-draw').addEventListener('click', toggleDraw);
  $('mp-undo').addEventListener('click', undoPoint);
  $('mp-clear').addEventListener('click', clearBoundary);
  $('mp-capture').addEventListener('click', doCapture);

  return root;
}

function applyProvider(id) {
  const p = providerById(id);
  $('mp-url').value = p.template;
  $('mp-url').closest('.mp-bar').style.display = id === 'custom' ? '' : 'none';
  $('mp-attrib').textContent = p.attribution + (p.note ? ` — ${p.note}` : '');
  refreshTileLayer();
}

function currentProvider() {
  const id = $('mp-provider').value;
  const p = providerById(id);
  return { ...p, template: $('mp-url').value.trim() || p.template };
}

function refreshTileLayer() {
  if (!map) return;
  const p = currentProvider();
  if (tileLayer) map.removeLayer(tileLayer);
  tileLayer = L.tileLayer(p.template, {
    maxZoom: p.maxZoom, maxNativeZoom: p.maxZoom,
    crossOrigin: true, attribution: p.attribution,
  }).addTo(map);
}

// ---- place search (OSM Nominatim) -------------------------------------------

async function doSearch() {
  const q = $('mp-search').value.trim();
  const box = $('mp-results');
  if (!q) return;
  box.innerHTML = '<div class="mp-result muted">Searching…</div>';
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const list = await res.json();
    box.innerHTML = '';
    if (!list.length) { box.innerHTML = '<div class="mp-result muted">No matches.</div>'; return; }
    for (const item of list) {
      const row = el('button', 'mp-result', item.display_name);
      row.addEventListener('click', () => {
        box.innerHTML = '';
        $('mp-search').value = item.display_name.split(',')[0];
        const bb = item.boundingbox?.map(Number);
        if (bb && bb.length === 4) {
          map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]], { maxZoom: 17 });
        } else {
          map.setView([Number(item.lat), Number(item.lon)], 16);
        }
      });
      box.appendChild(row);
    }
  } catch {
    box.innerHTML = '<div class="mp-result muted">Search unavailable (offline?).</div>';
  }
}

function locateMe() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    (pos) => map.setView([pos.coords.latitude, pos.coords.longitude], 17),
    () => { $('mp-hint').textContent = 'Location unavailable — search or pan instead.'; },
    { enableHighAccuracy: true, timeout: 8000 },
  );
}

// ---- boundary drawing -------------------------------------------------------

function toggleDraw() {
  drawing = !drawing;
  $('mp-draw').classList.toggle('active', drawing);
  $('mp-draw').textContent = drawing ? 'Drawing… (click map)' : 'Draw boundary';
  $('mp-hint').textContent = drawing
    ? 'Click to drop corner points around the orchard. Click "Draw boundary" again when done.'
    : 'Pan/zoom to your orchard. Optionally trace its border.';
  map.getContainer().style.cursor = drawing ? 'crosshair' : '';
}

function redrawBoundary() {
  if (boundaryLine) { map.removeLayer(boundaryLine); boundaryLine = null; }
  vertexMarkers.forEach((m) => map.removeLayer(m));
  vertexMarkers = [];
  if (boundaryPts.length) {
    boundaryLine = L.polygon(boundaryPts, {
      color: '#4ec0c8', weight: 2, fillColor: '#4ec0c8', fillOpacity: 0.12,
    }).addTo(map);
    boundaryPts.forEach((pt) => {
      vertexMarkers.push(L.circleMarker(pt, {
        radius: 4, color: '#4ec0c8', fillColor: '#0c0f10', fillOpacity: 1, weight: 2,
      }).addTo(map));
    });
  }
  $('mp-undo').disabled = boundaryPts.length === 0;
  $('mp-clear').disabled = boundaryPts.length === 0;
}

function onMapClick(e) {
  if (!drawing) return;
  boundaryPts.push(e.latlng);
  redrawBoundary();
}

function undoPoint() { boundaryPts.pop(); redrawBoundary(); }
function clearBoundary() { boundaryPts = []; redrawBoundary(); }

// ---- capture ----------------------------------------------------------------

// pad a bounds by a fraction on each side
function padBounds(b, frac = 0.08) {
  const dLat = (b.north - b.south) * frac;
  const dLon = (b.east - b.west) * frac;
  return { north: b.north + dLat, south: b.south - dLat, east: b.east + dLon, west: b.west - dLon };
}

async function doCapture() {
  const p = currentProvider();
  let bounds;
  if (boundaryPts.length >= 3) {
    const lats = boundaryPts.map((q) => q.lat);
    const lons = boundaryPts.map((q) => q.lng);
    bounds = padBounds({
      north: Math.max(...lats), south: Math.min(...lats),
      east: Math.max(...lons), west: Math.min(...lons),
    });
  } else {
    const b = map.getBounds();
    bounds = { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() };
  }

  const btn = $('mp-capture');
  btn.disabled = true;
  btn.textContent = 'Capturing…';
  try {
    const { canvas, plan } = await captureBackground(bounds, p.template, { maxZoom: p.maxZoom });
    const boundaryImg = boundaryPts.map((q) => geoToImagePixel(q.lat, q.lng, plan));
    const mapRef = {
      provider: p.id,
      template: p.id === 'custom' ? null : p.template, // don't persist custom (may hold a key)
      north: bounds.north, south: bounds.south, east: bounds.east, west: bounds.west,
      zoom: plan.zoom,
    };
    onCaptureCb?.({
      canvas,
      widthPx: plan.widthPx,
      heightPx: plan.heightPx,
      mpp: plan.mpp,
      mapRef,
      boundary: boundaryImg,
      attribution: p.attribution,
    });
    closeMapPicker();
  } catch (err) {
    $('mp-hint').textContent = `Capture failed: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Use this area →';
  }
}

// ---- open / close -----------------------------------------------------------

export async function openMapPicker({ onCapture, onError }) {
  const fail = (msg) => {
    if (onError) onError(msg); else alert(msg);
  };
  const root = $('map-modal');
  if (!root) { fail('Map picker container is missing.'); return; }

  // Show the modal immediately with a loading note, then load Leaflet.
  onCaptureCb = onCapture;
  try {
    await ensureLeaflet();
  } catch (e) {
    fail(`Map library could not load (${e.message}). Check your network/firewall, or self-host Leaflet — see the README.`);
    return;
  }

  buildModal();
  root.hidden = false;

  if (!map) {
    map = L.map('mp-map', { zoomControl: true, attributionControl: false })
      .setView([39.5, -98.35], 4); // continental US overview
    refreshTileLayer();
    map.on('click', onMapClick);
  }
  boundaryPts = [];
  redrawBoundary();
  setTimeout(() => map.invalidateSize(), 60); // container just became visible
}

export function closeMapPicker() {
  const root = $('map-modal');
  if (root) root.hidden = true;
  if (drawing) toggleDraw();
}

// Recapture a saved map-backed mission (no boundary redraw here).
export async function recaptureFromRef(mapRef) {
  const p = providerById(mapRef.provider);
  const template = mapRef.template || p.template;
  const bounds = {
    north: mapRef.north, south: mapRef.south, east: mapRef.east, west: mapRef.west,
  };
  const { canvas, plan } = await captureBackground(bounds, template, { zoom: mapRef.zoom, maxZoom: p.maxZoom });
  return { canvas, widthPx: plan.widthPx, heightPx: plan.heightPx, mpp: plan.mpp };
}
