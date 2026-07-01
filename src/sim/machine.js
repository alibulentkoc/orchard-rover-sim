// src/sim/machine.js
// The reducer / transition function. This is the ONLY module that changes
// `state.mode` and `state.rover.state`. Everything else dispatches actions.

import { state, emit, markDirty } from '../state.js';
import {
  buildRouteCache, lengthAtIndex, imagePixelsToMeters, clamp,
} from '../geometry.js';

export const DELIVER_DWELL_SEC = 3;
const ILLUSTRATIVE_MPP = 0.1; // arbitrary scale so motion still works uncalibrated

const ACTIVE_ROVER = new Set([
  'EN_ROUTE', 'AWAITING_AUTHORIZATION', 'DELIVERING', 'RETURNING', 'HOLD',
]);

// ---- derived helpers ---------------------------------------------------------

function recomputeRouteCache() {
  const r = state.route;
  const cache = buildRouteCache(r.points);
  r.segmentLengths = cache.segmentLengths;
  r.cumulativeLengths = cache.cumulativeLengths;
  r.totalLengthPx = cache.totalLengthPx;
}

function reindexRoute() {
  const r = state.route;
  const n = r.points.length;
  r.pickupIndex = n ? 0 : -1;
  r.deliveryIndex = n >= 2 ? n - 1 : -1;
  // Default behaviour: the authorization hold sits at the delivery point and
  // follows it as the route grows. Only a deliberate SET_HOLD_POINT pins it.
  if (!r.holdIsCustom) {
    r.holdIndex = r.deliveryIndex;
  } else if (r.holdIndex < 0 || r.holdIndex > r.deliveryIndex) {
    r.holdIndex = r.deliveryIndex;
    r.holdIsCustom = false;
  }
  recomputeRouteCache();
}

export function routeReady() {
  return state.route.points.length >= 2 && state.route.deliveryIndex >= 1;
}

function backgroundReadyMode() {
  if (!state.background.image) return 'NO_BACKGROUND';
  if (routeReady()) return 'READY';
  if (state.route.points.length) return 'ROUTE_EDIT';
  return state.background.mpp != null || state.runtime.illustrative
    ? 'CALIBRATED' : 'BACKGROUND_LOADED';
}

function setAlert(level, text) {
  state.runtime.alert = { level, text };
}

function effectiveMpp() {
  return state.background.mpp || ILLUSTRATIVE_MPP;
}

// Distance remaining (image px) given the current rover phase.
export function computeRemainingPx() {
  const r = state.rover;
  const deliveryLen = lengthAtIndex(state.route, state.route.deliveryIndex);
  switch (r.state) {
    case 'EN_ROUTE':
    case 'AWAITING_AUTHORIZATION':
    case 'DELIVERING':
      return Math.max(0, (deliveryLen - r.progressPx) + deliveryLen);
    case 'RETURNING':
      return Math.max(0, r.progressPx);
    default:
      return 0;
  }
}

function refreshEta() {
  const r = state.rover;
  r.distanceRemainingPx = computeRemainingPx();
  const remM = imagePixelsToMeters(r.distanceRemainingPx, effectiveMpp());
  r.etaSec = r.speedMps > 0 ? remM / r.speedMps : 0;
}

// ---- dispatch ----------------------------------------------------------------

export function dispatch(action) {
  const r = state.rover;
  const rt = state.runtime;

  switch (action.type) {
    case 'LOAD_BACKGROUND': {
      const { image, kind, ref, view, mpp } = action;
      state.background = {
        kind, ref, image,
        widthPx: action.widthPx ?? image.naturalWidth,
        heightPx: action.heightPx ?? image.naturalHeight,
        mpp: mpp ?? null,
        mapRef: action.mapRef ?? null,
      };
      state.view = view;
      // a background swap invalidates the existing route + run
      state.route = {
        points: [], pickupIndex: 0, deliveryIndex: -1, holdIndex: -1,
        holdIsCustom: false,
        segmentLengths: [], cumulativeLengths: [], totalLengthPx: 0,
      };
      state.field = { boundary: (action.boundary || []).map((p) => ({ ix: p.ix, iy: p.iy })) };
      Object.assign(r, {
        state: 'IDLE', progressPx: 0, batteryPct: 100, headingRad: 0,
        etaSec: 0, distanceRemainingPx: 0, faultReason: null,
        _prevState: null, _deliverTimer: 0,
      });
      rt.illustrative = mpp == null && kind === 'sample' ? false : rt.illustrative;
      rt.calib = { active: false, mode: null, p1: null, p2: null };
      rt.selectedHandleIndex = -1;
      state.mode = mpp != null ? 'CALIBRATED' : 'BACKGROUND_LOADED';
      setAlert('info', kind === 'map'
        ? 'Satellite background captured and auto-calibrated from the map. Draw a delivery route.'
        : (mpp != null
          ? 'Background loaded and pre-calibrated. Draw a route over the rows.'
          : 'Background loaded. Calibrate scale, or continue in illustrative mode.'));
      markDirty('bg', 'route');

      // If a mission was waiting on an uploaded image, apply it now.
      if (rt.pendingMission && kind === 'upload') {
        applyMissionData(rt.pendingMission);
        rt.pendingMission = null;
      }
      break;
    }

    case 'SET_VIEW': {
      state.view = { ...state.view, ...action.view };
      markDirty('bg', 'route');
      break;
    }

    case 'BEGIN_CALIBRATION': {
      if (!state.background.image) break;
      rt.calib = { active: true, mode: action.mode, p1: null, p2: null };
      state.mode = 'CALIBRATING';
      setAlert('info', action.mode === 'line'
        ? 'Click two points a known distance apart, then enter the length.'
        : 'Enter the real-world width of the whole image.');
      markDirty('route');
      break;
    }

    case 'CALIB_POINT': {
      if (!rt.calib.active || rt.calib.mode !== 'line') break;
      const p = { ix: action.ix, iy: action.iy };
      if (!rt.calib.p1) rt.calib.p1 = p;
      else rt.calib.p2 = p;
      markDirty('route');
      break;
    }

    case 'CANCEL_CALIBRATION': {
      rt.calib = { active: false, mode: null, p1: null, p2: null };
      state.mode = backgroundReadyMode();
      markDirty('route');
      break;
    }

    case 'SET_MPP': {
      state.background.mpp = action.mpp;
      rt.illustrative = false;
      rt.calib = { active: false, mode: null, p1: null, p2: null };
      state.mode = backgroundReadyMode();
      setAlert('info', `Scale set: ${action.mpp.toFixed(4)} m/px. Physics is now metre-true.`);
      refreshEta();
      markDirty('route');
      break;
    }

    case 'SET_ILLUSTRATIVE': {
      rt.illustrative = true;
      state.background.mpp = null;
      rt.calib = { active: false, mode: null, p1: null, p2: null };
      state.mode = backgroundReadyMode();
      setAlert('warn', 'Illustrative mode: motion is shown but distances are not metre-true.');
      markDirty('route');
      break;
    }

    case 'ENTER_ROUTE_EDIT': {
      if (!state.background.image) break;
      if (state.mode === 'RUNNING' || state.mode === 'PAUSED') break;
      state.mode = 'ROUTE_EDIT';
      r.state = 'IDLE';
      r.progressPx = 0;
      setAlert('info', 'Route edit: click to add points. First point is pickup, last is delivery.');
      markDirty('route');
      break;
    }

    case 'ADD_ROUTE_POINT': {
      if (!state.background.image) break;
      if (['RUNNING', 'PAUSED', 'COMPLETE'].includes(state.mode)) break;
      state.route.points.push({ ix: action.ix, iy: action.iy });
      rt.selectedHandleIndex = state.route.points.length - 1;
      reindexRoute();
      state.mode = routeReady() ? 'READY' : 'ROUTE_EDIT';
      if (routeReady()) setAlert('info', 'Route ready. Press Start to launch the rover.');
      markDirty('route');
      break;
    }

    case 'MOVE_ROUTE_POINT': {
      const pts = state.route.points;
      if (action.index < 0 || action.index >= pts.length) break;
      pts[action.index] = { ix: action.ix, iy: action.iy };
      recomputeRouteCache();
      markDirty('route');
      break;
    }

    case 'INSERT_ROUTE_POINT': {
      const { segIndex, ix, iy } = action;
      state.route.points.splice(segIndex + 1, 0, { ix, iy });
      rt.selectedHandleIndex = segIndex + 1;
      reindexRoute();
      markDirty('route');
      break;
    }

    case 'DELETE_ROUTE_POINT': {
      const pts = state.route.points;
      if (action.index < 0 || action.index >= pts.length) break;
      pts.splice(action.index, 1);
      rt.selectedHandleIndex = -1;
      reindexRoute();
      state.mode = routeReady() ? 'READY'
        : (pts.length ? 'ROUTE_EDIT' : backgroundReadyMode());
      markDirty('route');
      break;
    }

    case 'SELECT_HANDLE': {
      rt.selectedHandleIndex = action.index;
      markDirty('route');
      break;
    }

    case 'SET_HOLD_POINT': {
      const i = action.index;
      if (i >= 0 && i <= state.route.deliveryIndex) {
        state.route.holdIndex = i;
        state.route.holdIsCustom = i !== state.route.deliveryIndex;
        setAlert('info', i === state.route.deliveryIndex
          ? 'Authorization hold reset to the delivery point.'
          : `Authorization hold set at waypoint ${i + 1}.`);
        markDirty('route');
      }
      break;
    }

    case 'CLEAR_ROUTE': {
      state.route = {
        points: [], pickupIndex: 0, deliveryIndex: -1, holdIndex: -1,
        holdIsCustom: false,
        segmentLengths: [], cumulativeLengths: [], totalLengthPx: 0,
      };
      rt.selectedHandleIndex = -1;
      r.state = 'IDLE';
      r.progressPx = 0;
      state.mode = backgroundReadyMode();
      setAlert('info', 'Route cleared.');
      markDirty('route');
      break;
    }

    case 'SET_ROVER_PARAM': {
      if (['speedMps', 'drainPerMeter', 'cropMeters'].includes(action.key)) {
        r[action.key] = action.value;
        refreshEta();
      }
      break;
    }

    case 'START_MISSION': {
      if (!routeReady() || !['READY', 'CALIBRATED', 'COMPLETE'].includes(state.mode)) break;
      Object.assign(r, {
        state: 'EN_ROUTE', progressPx: 0, batteryPct: 100,
        faultReason: null, _deliverTimer: 0, _prevState: null,
      });
      state.mode = 'RUNNING';
      rt.lastFrameTs = 0;
      refreshEta();
      setAlert('info', 'Mission underway — en route to the hold point.');
      break;
    }

    case 'AUTHORIZE': {
      if (r.state !== 'AWAITING_AUTHORIZATION') break;
      r.state = 'DELIVERING';
      r._deliverTimer = 0;
      setAlert('info', 'Delivery authorized.');
      break;
    }

    case 'PAUSE': {
      if (state.mode !== 'RUNNING') break;
      state.mode = 'PAUSED';
      r._prevState = r.state;
      r.state = 'HOLD';
      rt.lastFrameTs = 0;
      setAlert('warn', 'Mission held by operator.');
      break;
    }

    case 'RESUME': {
      if (state.mode !== 'PAUSED') break;
      state.mode = 'RUNNING';
      r.state = r._prevState || 'EN_ROUTE';
      r._prevState = null;
      rt.lastFrameTs = 0;
      setAlert('info', 'Mission resumed.');
      break;
    }

    case 'ABORT': {
      if (!ACTIVE_ROVER.has(r.state)) break;
      if (state.mode === 'PAUSED') state.mode = 'RUNNING';
      r.state = 'RETURNING';
      r._prevState = null;
      rt.lastFrameTs = 0;
      setAlert('warn', 'Mission aborted — returning to pickup.');
      break;
    }

    case 'RESET': {
      Object.assign(r, {
        state: 'IDLE', progressPx: 0, batteryPct: 100, headingRad: 0,
        etaSec: 0, distanceRemainingPx: 0, faultReason: null,
        _prevState: null, _deliverTimer: 0,
      });
      state.mode = backgroundReadyMode();
      setAlert('info', 'Rover reset to pickup.');
      break;
    }

    case 'SET_TIMESCALE': {
      rt.timeScale = clamp(action.value, 0.25, 16);
      break;
    }

    case 'APPLY_MISSION_DATA': {
      applyMissionData(action.mission);
      break;
    }

    case 'STASH_PENDING_MISSION': {
      rt.pendingMission = action.mission;
      setAlert('warn', 'This mission used an uploaded image. Upload the matching image to continue.');
      break;
    }

    // ---- internal events dispatched by the physics step ----
    case 'SIM_REACH_HOLD': {
      r.state = 'AWAITING_AUTHORIZATION';
      r.progressPx = lengthAtIndex(state.route, state.route.holdIndex);
      setAlert('warn', 'Awaiting authorization at the hold point.');
      break;
    }

    case 'SIM_DELIVER_DONE': {
      r.state = 'RETURNING';
      setAlert('info', 'Package delivered — returning to pickup.');
      break;
    }

    case 'SIM_REACH_PICKUP': {
      r.state = 'COMPLETE';
      state.mode = 'COMPLETE';
      setAlert('info', 'Mission complete. Rover home at pickup.');
      break;
    }

    case 'SIM_BATTERY_EMPTY': {
      r.state = 'FAULT';
      r.faultReason = 'Battery depleted';
      setAlert('fault', 'FAULT: battery depleted. Reset to recover.');
      break;
    }

    default:
      return; // unknown action: no-op, no emit
  }

  emit();
}

// Apply route + view + rover settings from a parsed mission (image already set).
function applyMissionData(mission) {
  if (mission.view) state.view = { ...mission.view };
  if (mission.field && Array.isArray(mission.field.boundary)) {
    state.field = { boundary: mission.field.boundary.map((p) => ({ ix: p.ix, iy: p.iy })) };
  }
  const r = mission.route || {};
  state.route.points = (r.points || []).map((p) => ({ ix: p.ix, iy: p.iy }));
  recomputeRouteCache();
  state.route.pickupIndex = r.pickupIndex ?? 0;
  state.route.deliveryIndex = r.deliveryIndex ?? (state.route.points.length - 1);
  state.route.holdIndex = r.holdIndex ?? state.route.deliveryIndex;
  // Older saves predate the flag: infer "custom" when hold differs from delivery.
  state.route.holdIsCustom = r.holdIsCustom
    ?? (state.route.holdIndex !== state.route.deliveryIndex);
  if (mission.rover) {
    for (const k of ['speedMps', 'drainPerMeter', 'cropMeters']) {
      if (typeof mission.rover[k] === 'number') state.rover[k] = mission.rover[k];
    }
  }
  state.rover.state = 'IDLE';
  state.rover.progressPx = 0;
  state.mode = routeReady() ? 'READY' : (state.route.points.length ? 'ROUTE_EDIT' : backgroundReadyMode());
  setAlert('info', 'Mission loaded.');
  markDirty('bg', 'route');
  emit();
}
