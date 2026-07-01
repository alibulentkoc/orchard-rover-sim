// src/sim/physics.js
// Advances the rover one frame and returns the sim events that should be
// dispatched into the machine. This module mutates only numeric rover fields
// (progress, heading, battery, eta); it never changes rover.state/mode itself.

import { sampleRoute, lengthAtIndex, imagePixelsToMeters, clamp } from '../geometry.js';
import { DELIVER_DWELL_SEC, computeRemainingPx } from './machine.js';

const ILLUSTRATIVE_MPP = 0.1;

export function stepPhysics(state, dt) {
  const events = [];
  const route = state.route;
  const r = state.rover;

  if (!route.points.length || route.totalLengthPx <= 0) return events;

  const mppEff = state.background.mpp || ILLUSTRATIVE_MPP;
  const deliveryLen = lengthAtIndex(route, route.deliveryIndex);
  const holdLen = lengthAtIndex(route, route.holdIndex);

  const movingForward = r.state === 'EN_ROUTE'
    || (r.state === 'DELIVERING' && r.progressPx < deliveryLen - 1e-6);
  const movingBack = r.state === 'RETURNING';
  const advancing = state.mode === 'RUNNING' && (movingForward || movingBack);

  if (advancing) {
    const dsMeters = r.speedMps * dt * state.runtime.timeScale;
    const dsPx = dsMeters / mppEff;
    r.progressPx += (movingBack ? -1 : 1) * dsPx;
    r.batteryPct = Math.max(0, r.batteryPct - r.drainPerMeter * Math.abs(dsMeters));

    if (r.state === 'EN_ROUTE' && r.progressPx >= holdLen) {
      r.progressPx = holdLen;
      events.push({ type: 'SIM_REACH_HOLD' });
    } else if (r.state === 'DELIVERING' && r.progressPx >= deliveryLen) {
      r.progressPx = deliveryLen;
    } else if (r.state === 'RETURNING' && r.progressPx <= 0) {
      r.progressPx = 0;
      events.push({ type: 'SIM_REACH_PICKUP' });
    }

    if (r.batteryPct <= 0) events.push({ type: 'SIM_BATTERY_EMPTY' });
  }

  // Dwell at the delivery point (final approach finished), then hand back to return.
  if (state.mode === 'RUNNING' && r.state === 'DELIVERING' && r.progressPx >= deliveryLen - 1e-6) {
    r._deliverTimer += dt * state.runtime.timeScale;
    if (r._deliverTimer >= DELIVER_DWELL_SEC) {
      r._deliverTimer = 0;
      events.push({ type: 'SIM_DELIVER_DONE' });
    }
  }

  // Pose (heading flips when reversing home).
  const pose = sampleRoute(route, clamp(r.progressPx, 0, route.totalLengthPx));
  r.headingRad = movingBack ? pose.headingRad + Math.PI : pose.headingRad;

  // Telemetry readouts.
  r.distanceRemainingPx = computeRemainingPx();
  const remM = imagePixelsToMeters(r.distanceRemainingPx, mppEff);
  r.etaSec = r.speedMps > 0 ? remM / r.speedMps : 0;

  return events;
}
