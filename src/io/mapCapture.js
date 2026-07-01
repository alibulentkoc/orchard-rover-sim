// src/io/mapCapture.js
// Turns a geographic extent into an orchard background by stitching XYZ tiles
// onto an offscreen canvas. Because the app only ever *draws* the background
// (never reads pixels back), the canvas can be used directly — no toDataURL,
// so cross-origin tiles never taint anything and no API key is required for
// keyless providers.
//
// The extent is georeferenced, so metres-per-pixel is known exactly and the
// background loads pre-calibrated.

import { tileUrl } from './mapProviders.js';

const TILE = 256;
const EARTH_MPP_Z0 = 156543.03392804097; // metres/pixel at equator, zoom 0, 256px tiles

// ---- pure Web Mercator helpers (unit-tested) --------------------------------

// Geographic (lat,lon) -> global pixel coordinates at zoom z (256px tiles).
export function project(lat, lon, z) {
  const scale = TILE * 2 ** z;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

// Ground resolution (metres per pixel) at a latitude and zoom.
export function metersPerPixel(lat, z) {
  return (EARTH_MPP_Z0 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

// Choose the highest zoom whose output stays within pixel + tile budgets.
export function pickZoom(bounds, { maxZoom = 19, maxOutputPx = 2560, maxTiles = 300 } = {}) {
  for (let z = maxZoom; z >= 1; z--) {
    const nw = project(bounds.north, bounds.west, z);
    const se = project(bounds.south, bounds.east, z);
    const w = Math.abs(se.x - nw.x);
    const h = Math.abs(se.y - nw.y);
    const tiles = (Math.floor(se.x / TILE) - Math.floor(nw.x / TILE) + 1)
      * (Math.floor(se.y / TILE) - Math.floor(nw.y / TILE) + 1);
    if (Math.max(w, h) <= maxOutputPx && tiles <= maxTiles) return z;
  }
  return 1;
}

// Full capture plan: output size, tile grid, and calibration.
export function computeCapturePlan(bounds, opts = {}) {
  const zoom = opts.zoom ?? pickZoom(bounds, opts);
  const nw = project(bounds.north, bounds.west, zoom);
  const se = project(bounds.south, bounds.east, zoom);
  const originX = Math.min(nw.x, se.x);
  const originY = Math.min(nw.y, se.y);
  const widthPx = Math.max(1, Math.round(Math.abs(se.x - nw.x)));
  const heightPx = Math.max(1, Math.round(Math.abs(se.y - nw.y)));

  const tMinX = Math.floor(originX / TILE);
  const tMaxX = Math.floor((originX + widthPx - 1) / TILE);
  const tMinY = Math.floor(originY / TILE);
  const tMaxY = Math.floor((originY + heightPx - 1) / TILE);

  const tiles = [];
  for (let tx = tMinX; tx <= tMaxX; tx++) {
    for (let ty = tMinY; ty <= tMaxY; ty++) {
      tiles.push({ tx, ty, dx: tx * TILE - originX, dy: ty * TILE - originY });
    }
  }

  const centerLat = (bounds.north + bounds.south) / 2;
  return {
    zoom, originX, originY, widthPx, heightPx, tiles,
    mpp: metersPerPixel(centerLat, zoom),
    centerLat,
  };
}

// Convert a geographic point into pixel coordinates of the captured image.
export function geoToImagePixel(lat, lon, plan) {
  const p = project(lat, lon, plan.zoom);
  return { ix: p.x - plan.originX, iy: p.y - plan.originY };
}

// ---- tile loading + stitching (DOM) -----------------------------------------

function loadTile(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // harmless; app never reads pixels back
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // missing tile -> leave a gap, don't fail
    img.src = url;
  });
}

// Stitch the plan's tiles onto a canvas and return it (usable as background.image).
export async function captureBackground(bounds, template, opts = {}) {
  const plan = computeCapturePlan(bounds, opts);
  const canvas = document.createElement('canvas');
  canvas.width = plan.widthPx;
  canvas.height = plan.heightPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0c0f10';
  ctx.fillRect(0, 0, plan.widthPx, plan.heightPx);

  const imgs = await Promise.all(
    plan.tiles.map((t) => loadTile(tileUrl(template, t.tx, t.ty, plan.zoom))),
  );
  imgs.forEach((img, i) => {
    if (img) ctx.drawImage(img, plan.tiles[i].dx, plan.tiles[i].dy, TILE, TILE);
  });

  return { canvas, plan };
}
