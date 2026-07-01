// src/state.js
// Single source of truth for mission + rover state, with a minimal pub/sub.
// Only sim/machine.js mutates `mode` and `rover.state` (via dispatch). Other
// modules read freely and call markDirty()/emit() through the machine.

export const MISSION_MODES = [
  'NO_BACKGROUND', 'BACKGROUND_LOADED', 'CALIBRATING', 'CALIBRATED',
  'ROUTE_EDIT', 'READY', 'RUNNING', 'PAUSED', 'COMPLETE',
];

export const ROVER_STATES = [
  'IDLE', 'EN_ROUTE', 'AWAITING_AUTHORIZATION', 'DELIVERING',
  'RETURNING', 'HOLD', 'FAULT', 'COMPLETE',
];

export function createInitialState() {
  return {
    mode: 'NO_BACKGROUND',

    background: {
      kind: null,        // 'sample' | 'upload'
      ref: null,         // sample id, or original filename for uploads
      image: null,       // HTMLImageElement, in memory only
      widthPx: 0,
      heightPx: 0,
      mpp: null,         // metres per pixel; null = uncalibrated / illustrative
      mapRef: null,      // for map-sourced backgrounds: {provider,template,bounds,zoom}
    },

    view: { tx: 0, ty: 0, z: 1 },

    // Optional orchard boundary traced on the map, stored in image space.
    field: { boundary: [] },  // [{ ix, iy }]

    route: {
      points: [],        // [{ ix, iy }] in image space
      pickupIndex: 0,
      deliveryIndex: -1,
      holdIndex: -1,
      holdIsCustom: false, // false = hold tracks delivery; true = operator pinned it
      segmentLengths: [],
      cumulativeLengths: [],
      totalLengthPx: 0,
    },

    rover: {
      state: 'IDLE',
      speedMps: 1.6,
      batteryPct: 100,
      drainPerMeter: 0.012,
      cropMeters: 22,
      progressPx: 0,
      headingRad: 0,
      etaSec: 0,
      distanceRemainingPx: 0,
      faultReason: null,
      _prevState: null,    // restored on RESUME
      _deliverTimer: 0,    // dwell at the delivery point
    },

    runtime: {
      lastFrameTs: 0,
      timeScale: 1,
      isDragging: false,
      selectedHandleIndex: -1,
      throttleUiAtMs: 0,
      illustrative: false,            // physics shown but not metre-true
      calib: { active: false, mode: null, p1: null, p2: null },
      alert: { level: 'info', text: 'Load a sample orchard or upload a background to begin.' },
      pendingMission: null,           // mission awaiting an uploaded image reattach
      dirty: { bg: true, route: true },
    },
  };
}

export const state = createInitialState();

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit() {
  for (const fn of listeners) fn(state);
}

export function markDirty(...layers) {
  for (const l of layers) state.runtime.dirty[l] = true;
}

// Replace all fields in place (keeps the exported `state` reference stable).
export function resetStateInPlace() {
  Object.assign(state, createInitialState());
}
