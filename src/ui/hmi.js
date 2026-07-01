// src/ui/hmi.js
// The operator console: telemetry readouts, alert strip, calibration inputs,
// and run controls. Buttons only dispatch actions — they never touch canvases
// or mutate state directly.

import { dispatch, routeReady } from '../sim/machine.js';
import { dist, imagePixelsToMeters } from '../geometry.js';

const $ = (id) => document.getElementById(id);

export function initHmi() {
  $('btn-start').addEventListener('click', () => dispatch({ type: 'START_MISSION' }));
  $('btn-authorize').addEventListener('click', () => dispatch({ type: 'AUTHORIZE' }));
  $('btn-abort').addEventListener('click', () => dispatch({ type: 'ABORT' }));
  $('btn-reset').addEventListener('click', () => dispatch({ type: 'RESET' }));

  $('btn-hold').addEventListener('click', () => {
    dispatch({ type: window.__missionMode === 'PAUSED' ? 'RESUME' : 'PAUSE' });
  });

  const ts = $('timescale');
  ts.addEventListener('input', () => {
    const v = Number(ts.value);
    dispatch({ type: 'SET_TIMESCALE', value: v });
    $('timescale-val').textContent = `${v.toFixed(2)}×`;
  });

  $('cfg-speed').addEventListener('input', (e) => {
    dispatch({ type: 'SET_ROVER_PARAM', key: 'speedMps', value: Number(e.target.value) });
    $('cfg-speed-val').textContent = `${Number(e.target.value).toFixed(1)} m/s`;
  });
  $('cfg-crop').addEventListener('input', (e) => {
    dispatch({ type: 'SET_ROVER_PARAM', key: 'cropMeters', value: Number(e.target.value) });
    $('cfg-crop-val').textContent = `${e.target.value} m`;
  });

  // calibration inline inputs
  $('calib-set').addEventListener('click', commitCalibration);
  $('calib-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') commitCalibration(); });
  $('calib-cancel').addEventListener('click', () => dispatch({ type: 'CANCEL_CALIBRATION' }));
}

function commitCalibration() {
  const state = window.__state;
  const meters = Number($('calib-input').value);
  if (!Number.isFinite(meters) || meters <= 0) return;
  const calib = state.runtime.calib;
  let mpp = null;
  if (calib.mode === 'line' && calib.p1 && calib.p2) {
    const px = dist(calib.p1.ix, calib.p1.iy, calib.p2.ix, calib.p2.iy);
    if (px > 0) mpp = meters / px;
  } else if (calib.mode === 'width') {
    mpp = meters / state.background.widthPx;
  }
  if (mpp) dispatch({ type: 'SET_MPP', mpp });
}

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function updateHmi(state) {
  window.__missionMode = state.mode;
  window.__state = state;
  const r = state.rover;
  const illustrative = state.background.mpp == null;

  // state badge
  const badge = $('hud-state');
  const label = state.mode === 'PAUSED' ? 'HELD' : r.state.replace(/_/g, ' ');
  badge.textContent = label;
  badge.dataset.level = badgeLevel(state);

  // telemetry
  $('tl-speed').textContent = `${r.speedMps.toFixed(1)} m/s`;
  if (illustrative) {
    $('tl-dist').textContent = `${Math.round(r.distanceRemainingPx)} px`;
    $('tl-scale').textContent = 'illustrative';
  } else {
    const m = imagePixelsToMeters(r.distanceRemainingPx, state.background.mpp);
    $('tl-dist').textContent = m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
    $('tl-scale').textContent = `${state.background.mpp.toFixed(4)} m/px`;
  }
  $('tl-eta').textContent = illustrative ? '—' : fmtTime(r.etaSec);

  const batt = Math.round(r.batteryPct);
  $('tl-batt').textContent = `${batt}%`;
  const bar = $('batt-bar');
  bar.style.width = `${Math.max(0, batt)}%`;
  bar.dataset.level = batt <= 10 ? 'fault' : batt <= 30 ? 'warn' : 'ok';

  // alert strip
  const alert = $('alert');
  alert.textContent = state.runtime.alert.text;
  alert.dataset.level = state.runtime.alert.level;

  // controls
  const canStart = routeReady() && ['READY', 'CALIBRATED', 'COMPLETE'].includes(state.mode);
  $('btn-start').disabled = !canStart;

  const hold = $('btn-hold');
  hold.disabled = !['RUNNING', 'PAUSED'].includes(state.mode);
  hold.textContent = state.mode === 'PAUSED' ? 'Resume' : 'Hold';

  const auth = $('btn-authorize');
  const armed = r.state === 'AWAITING_AUTHORIZATION';
  auth.disabled = !armed;
  auth.classList.toggle('armed', armed);

  $('btn-abort').disabled = !['EN_ROUTE', 'AWAITING_AUTHORIZATION', 'DELIVERING', 'RETURNING', 'HOLD'].includes(r.state);
  $('btn-reset').disabled = r.state === 'IDLE' && state.mode !== 'COMPLETE';

  // calibration panel
  const calib = state.runtime.calib;
  const panel = $('calib-panel');
  const showPanel = calib.active && (calib.mode === 'width' || (calib.mode === 'line' && calib.p1 && calib.p2));
  panel.hidden = !showPanel;
  if (showPanel) {
    $('calib-label').textContent = calib.mode === 'width'
      ? 'Real width of the image (m)'
      : 'Real length of the drawn line (m)';
  }
}

function badgeLevel(state) {
  if (state.rover.state === 'FAULT') return 'fault';
  if (state.mode === 'PAUSED' || state.rover.state === 'AWAITING_AUTHORIZATION') return 'warn';
  if (state.rover.state === 'COMPLETE') return 'ok';
  if (state.mode === 'RUNNING') return 'ok';
  return 'idle';
}
