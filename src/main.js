// src/main.js
// Bootstraps the app: sizes the stacked canvases (DPR-aware), wires the toolbar
// and stage input, schedules layer redraws, and runs the animation loop.

import { state, subscribe } from './state.js';
import { dispatch } from './sim/machine.js';
import { stepPhysics } from './sim/physics.js';
import {
  fitView, imageToScreen, screenToImage, dist, pointSegment, clamp,
} from './geometry.js';
import { drawBackground } from './render/background.js';
import { drawRoute } from './render/route.js';
import { drawRover, drawCamera } from './render/rover.js';
import { loadImageFromFile, loadImageFromUrl, loadSampleManifest } from './io/imageLoad.js';
import { downloadMission, parseMissionFile } from './io/mission.js';
import { openMapPicker, recaptureFromRef } from './ui/mapPicker.js';
import { initHmi, updateHmi } from './ui/hmi.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');

const canvases = {
  bg: $('c-bg'),
  route: $('c-route'),
  rover: $('c-rover'),
  camera: $('camera'),
};
const ctx = {
  bg: canvases.bg.getContext('2d'),
  route: canvases.route.getContext('2d'),
  rover: canvases.rover.getContext('2d'),
  camera: canvases.camera.getContext('2d'),
};

const stageVp = { w: 0, h: 0 };
const cameraVp = { w: 0, h: 0 };

let manifest = { samples: [] };

// Background source can be an HTMLImageElement (samples/uploads) or a
// stitched HTMLCanvasElement (map capture); read dimensions uniformly.
function srcDims(src) {
  return { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height };
}

const MIN_Z = 0.03;
const MAX_Z = 24;
const HANDLE_HIT = 10;
const MID_HIT = 8;

// ---- canvas sizing ----------------------------------------------------------

function sizeCanvas(canvas, context, vp) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  vp.w = rect.width;
  vp.h = rect.height;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function sizeStage() {
  sizeCanvas(canvases.bg, ctx.bg, stageVp);
  sizeCanvas(canvases.route, ctx.route, stageVp);
  sizeCanvas(canvases.rover, ctx.rover, stageVp);
  state.runtime.dirty.bg = true;
  state.runtime.dirty.route = true;
}

function sizeCamera() {
  sizeCanvas(canvases.camera, ctx.camera, cameraVp);
}

// ---- background / mission loading -------------------------------------------

async function loadSampleById(id) {
  const s = manifest.samples.find((x) => x.id === id);
  if (!s) return;
  const img = await loadImageFromUrl(s.file);
  const d = srcDims(img);
  const view = fitView(d.w, d.h, stageVp.w, stageVp.h);
  dispatch({ type: 'LOAD_BACKGROUND', image: img, kind: 'sample', ref: s.id, mpp: s.mpp, view });
  syncControls();
}

// Called when the map picker returns a stitched satellite background.
function onMapCapture(cap) {
  const view = fitView(cap.widthPx, cap.heightPx, stageVp.w, stageVp.h);
  dispatch({
    type: 'LOAD_BACKGROUND',
    image: cap.canvas,
    kind: 'map',
    ref: cap.mapRef?.provider || 'map',
    mpp: cap.mpp,
    widthPx: cap.widthPx,
    heightPx: cap.heightPx,
    mapRef: cap.mapRef,
    boundary: cap.boundary,
    view,
  });
  syncControls();
}

async function loadUploadFile(file) {
  try {
    const img = await loadImageFromFile(file);
    const d = srcDims(img);
    const view = fitView(d.w, d.h, stageVp.w, stageVp.h);
    dispatch({ type: 'LOAD_BACKGROUND', image: img, kind: 'upload', ref: file.name, mpp: null, view });
    syncControls();
  } catch (err) {
    dispatch({ type: 'CANCEL_CALIBRATION' });
    state.runtime.alert = { level: 'fault', text: err.message };
    updateHmi(state);
  }
}

async function loadMissionFile(file) {
  let mission;
  try {
    mission = await parseMissionFile(file);
  } catch (err) {
    state.runtime.alert = { level: 'fault', text: err.message };
    updateHmi(state);
    return;
  }
  if (mission.background.kind === 'sample') {
    const s = manifest.samples.find((x) => x.id === mission.background.ref);
    if (!s) {
      state.runtime.alert = { level: 'fault', text: `Unknown sample: ${mission.background.ref}` };
      updateHmi(state);
      return;
    }
    const img = await loadImageFromUrl(s.file);
    const view = mission.view || fitView(img.naturalWidth, img.naturalHeight, stageVp.w, stageVp.h);
    dispatch({ type: 'LOAD_BACKGROUND', image: img, kind: 'sample', ref: s.id, mpp: mission.background.mpp ?? s.mpp, view });
    dispatch({ type: 'APPLY_MISSION_DATA', mission });
  } else if (mission.background.kind === 'map' && mission.background.mapRef) {
    // Re-fetch the satellite imagery from the saved location (no bytes stored).
    try {
      const cap = await recaptureFromRef(mission.background.mapRef);
      const view = mission.view || fitView(cap.widthPx, cap.heightPx, stageVp.w, stageVp.h);
      dispatch({
        type: 'LOAD_BACKGROUND', image: cap.canvas, kind: 'map',
        ref: mission.background.ref, mpp: mission.background.mpp ?? cap.mpp,
        widthPx: cap.widthPx, heightPx: cap.heightPx,
        mapRef: mission.background.mapRef, view,
      });
      dispatch({ type: 'APPLY_MISSION_DATA', mission });
    } catch (err) {
      state.runtime.alert = { level: 'fault', text: `Could not rebuild map background: ${err.message}` };
      updateHmi(state);
    }
  } else {
    // upload-backed mission: stash and wait for the user to attach the image
    dispatch({ type: 'STASH_PENDING_MISSION', mission });
  }
  syncControls();
}

// ---- toolbar wiring ---------------------------------------------------------

function wireToolbar() {
  $('sample-select').addEventListener('change', (e) => {
    if (e.target.value) loadSampleById(e.target.value);
  });

  $('btn-upload').addEventListener('click', () => $('file-bg').click());
  $('file-bg').addEventListener('change', (e) => {
    if (e.target.files[0]) loadUploadFile(e.target.files[0]);
    e.target.value = '';
  });

  $('btn-from-map').addEventListener('click', () => openMapPicker({
    onCapture: onMapCapture,
    onError: (msg) => { state.runtime.alert = { level: 'fault', text: msg }; updateHmi(state); },
  }));

  $('btn-cal-line').addEventListener('click', () => dispatch({ type: 'BEGIN_CALIBRATION', mode: 'line' }));
  $('btn-cal-width').addEventListener('click', () => dispatch({ type: 'BEGIN_CALIBRATION', mode: 'width' }));
  $('btn-illustrative').addEventListener('click', () => dispatch({ type: 'SET_ILLUSTRATIVE' }));

  $('btn-edit').addEventListener('click', () => dispatch({ type: 'ENTER_ROUTE_EDIT' }));
  $('btn-hold-point').addEventListener('click', () => {
    const i = state.runtime.selectedHandleIndex;
    if (i >= 0) dispatch({ type: 'SET_HOLD_POINT', index: i });
  });
  $('btn-clear').addEventListener('click', () => dispatch({ type: 'CLEAR_ROUTE' }));

  $('btn-save').addEventListener('click', () => downloadMission(state));
  $('btn-load').addEventListener('click', () => $('file-mission').click());
  $('file-mission').addEventListener('change', (e) => {
    if (e.target.files[0]) loadMissionFile(e.target.files[0]);
    e.target.value = '';
  });

  // drag and drop a background onto the stage
  ['dragenter', 'dragover'].forEach((ev) => stage.addEventListener(ev, (e) => {
    e.preventDefault();
    stage.classList.add('drag-over');
  }));
  ['dragleave', 'drop'].forEach((ev) => stage.addEventListener(ev, (e) => {
    e.preventDefault();
    stage.classList.remove('drag-over');
  }));
  stage.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files[0];
    if (file) loadUploadFile(file);
  });
}

// ---- stage input (pan / zoom / route + calibration) -------------------------

const EDITABLE = new Set(['ROUTE_EDIT', 'READY', 'CALIBRATED', 'BACKGROUND_LOADED', 'CALIBRATING']);

function localPoint(e) {
  const rect = stage.getBoundingClientRect();
  return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
}

function findHandle(sx, sy) {
  const pts = state.route.points;
  for (let i = pts.length - 1; i >= 0; i--) {
    const s = imageToScreen(pts[i].ix, pts[i].iy, state.view);
    if (dist(sx, sy, s.sx, s.sy) <= HANDLE_HIT) return i;
  }
  return -1;
}

function findMidpoint(sx, sy) {
  const pts = state.route.points;
  for (let i = 1; i < pts.length; i++) {
    const a = imageToScreen(pts[i - 1].ix, pts[i - 1].iy, state.view);
    const b = imageToScreen(pts[i].ix, pts[i].iy, state.view);
    const mx = (a.sx + b.sx) / 2;
    const my = (a.sy + b.sy) / 2;
    if (dist(sx, sy, mx, my) <= MID_HIT) return i - 1; // insert after this segment's start
  }
  return -1;
}

let drag = null; // { mode:'pan'|'handle', startSx, startSy, lastSx, lastSy, index, moved }

function onPointerDown(e) {
  if (!state.background.image) return;
  stage.setPointerCapture(e.pointerId);
  const { sx, sy } = localPoint(e);
  const editable = EDITABLE.has(state.mode);
  const handle = editable ? findHandle(sx, sy) : -1;

  if (handle >= 0) {
    dispatch({ type: 'SELECT_HANDLE', index: handle });
    drag = { mode: 'handle', index: handle, moved: false, startSx: sx, startSy: sy, lastSx: sx, lastSy: sy };
  } else {
    drag = { mode: 'pan', moved: false, startSx: sx, startSy: sy, lastSx: sx, lastSy: sy };
  }
}

function onPointerMove(e) {
  if (!drag) return;
  const { sx, sy } = localPoint(e);
  const dx = sx - drag.lastSx;
  const dy = sy - drag.lastSy;
  drag.lastSx = sx;
  drag.lastSy = sy;
  if (Math.abs(sx - drag.startSx) + Math.abs(sy - drag.startSy) > 3) drag.moved = true;

  if (drag.mode === 'handle') {
    const img = screenToImage(sx, sy, state.view);
    dispatch({ type: 'MOVE_ROUTE_POINT', index: drag.index, ix: img.ix, iy: img.iy });
  } else if (drag.moved) {
    dispatch({ type: 'SET_VIEW', view: { tx: state.view.tx + dx, ty: state.view.ty + dy } });
  }
}

function onPointerUp(e) {
  if (!drag) return;
  const { sx, sy } = localPoint(e);
  const wasClick = !drag.moved;

  if (wasClick && drag.mode !== 'handle') {
    const img = screenToImage(sx, sy, state.view);
    const calib = state.runtime.calib;
    if (calib.active && calib.mode === 'line') {
      dispatch({ type: 'CALIB_POINT', ix: img.ix, iy: img.iy });
    } else if (EDITABLE.has(state.mode) && state.mode !== 'CALIBRATING') {
      const mid = findMidpoint(sx, sy);
      if (mid >= 0) dispatch({ type: 'INSERT_ROUTE_POINT', segIndex: mid, ix: img.ix, iy: img.iy });
      else dispatch({ type: 'ADD_ROUTE_POINT', ix: img.ix, iy: img.iy });
    }
  }
  drag = null;
}

function onWheel(e) {
  if (!state.background.image) return;
  e.preventDefault();
  const { sx, sy } = localPoint(e);
  const factor = Math.exp(-e.deltaY * 0.0015);
  const z = clamp(state.view.z * factor, MIN_Z, MAX_Z);
  const before = screenToImage(sx, sy, state.view);
  const tx = sx - before.ix * z;
  const ty = sy - before.iy * z;
  dispatch({ type: 'SET_VIEW', view: { tx, ty, z } });
}

function onKey(e) {
  if (e.key === 'Escape' && state.runtime.calib.active) {
    dispatch({ type: 'CANCEL_CALIBRATION' });
  }
  if ((e.key === 'Delete' || e.key === 'Backspace')) {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const i = state.runtime.selectedHandleIndex;
    if (i >= 0 && EDITABLE.has(state.mode) && state.mode !== 'RUNNING') {
      e.preventDefault();
      dispatch({ type: 'DELETE_ROUTE_POINT', index: i });
    }
  }
}

// ---- control sync (reflect state into inputs) -------------------------------

function syncControls() {
  $('cfg-speed').value = state.rover.speedMps;
  $('cfg-speed-val').textContent = `${state.rover.speedMps.toFixed(1)} m/s`;
  $('cfg-crop').value = state.rover.cropMeters;
  $('cfg-crop-val').textContent = `${state.rover.cropMeters} m`;
  $('timescale').value = state.runtime.timeScale;
  $('timescale-val').textContent = `${state.runtime.timeScale.toFixed(2)}×`;
}

// ---- render scheduling + loop ----------------------------------------------

function flushDirty(s) {
  if (s.runtime.dirty.bg) { drawBackground(ctx.bg, s, stageVp); s.runtime.dirty.bg = false; }
  if (s.runtime.dirty.route) { drawRoute(ctx.route, s, stageVp); s.runtime.dirty.route = false; }
}

function frame(ts) {
  const s = state;
  if (!s.runtime.lastFrameTs) s.runtime.lastFrameTs = ts;
  let dt = (ts - s.runtime.lastFrameTs) / 1000;
  s.runtime.lastFrameTs = ts;
  dt = Math.min(dt, 0.05);

  if (s.mode === 'RUNNING') {
    const events = stepPhysics(s, dt);
    for (const ev of events) dispatch(ev);
  }

  flushDirty(s);
  drawRover(ctx.rover, s, stageVp);
  drawCamera(ctx.camera, s, cameraVp);

  if (ts - s.runtime.throttleUiAtMs > 100) {
    updateHmi(s);
    s.runtime.throttleUiAtMs = ts;
  }
  requestAnimationFrame(frame);
}

// ---- init -------------------------------------------------------------------

async function init() {
  initHmi();
  wireToolbar();

  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', () => { drag = null; });
  stage.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKey);

  // redraw dirty layers + refresh HMI on any state change
  subscribe((s) => { flushDirty(s); updateHmi(s); });

  const ro = new ResizeObserver(() => sizeStage());
  ro.observe(stage);
  const roCam = new ResizeObserver(() => sizeCamera());
  roCam.observe(canvases.camera);

  sizeStage();
  sizeCamera();
  syncControls();

  try {
    manifest = await loadSampleManifest();
    const sel = $('sample-select');
    for (const s of manifest.samples) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label || s.id;
      sel.appendChild(opt);
    }
    if (manifest.samples[0]) {
      sel.value = manifest.samples[0].id;
      await loadSampleById(manifest.samples[0].id); // first screen is already live
    }
  } catch (err) {
    state.runtime.alert = { level: 'fault', text: `Sample load failed: ${err.message}` };
    updateHmi(state);
  }

  requestAnimationFrame(frame);
}

init();
