// src/render/route.js
// Draws the route polyline, editable handles, pickup/hold/delivery markers,
// segment insertion hints (edit mode), and the calibration line overlay.
// Geometry is stored in image space; we project to screen for drawing only.

import { imageToScreen } from '../geometry.js';
import { palette } from './palette.js';

const EDIT_MODES = new Set(['ROUTE_EDIT', 'READY', 'CALIBRATED', 'BACKGROUND_LOADED']);

export function drawRoute(ctx, state, vp) {
  ctx.clearRect(0, 0, vp.w, vp.h);
  const c = palette();
  const { points, pickupIndex, deliveryIndex, holdIndex } = state.route;
  const view = state.view;
  const editable = EDIT_MODES.has(state.mode);

  // --- orchard field boundary (traced on the map) ---
  const boundary = state.field?.boundary;
  if (boundary && boundary.length >= 2) {
    ctx.save();
    ctx.beginPath();
    boundary.forEach((p, i) => {
      const s = imageToScreen(p.ix, p.iy, view);
      if (i === 0) ctx.moveTo(s.sx, s.sy); else ctx.lineTo(s.sx, s.sy);
    });
    if (boundary.length >= 3) ctx.closePath();
    ctx.fillStyle = 'rgba(78,192,200,0.07)';
    ctx.strokeStyle = 'rgba(78,192,200,0.55)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 5]);
    if (boundary.length >= 3) ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // --- calibration overlay ---
  const calib = state.runtime.calib;
  if (calib.active && calib.mode === 'line' && calib.p1) {
    const a = imageToScreen(calib.p1.ix, calib.p1.iy, view);
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 2;
    if (calib.p2) {
      const b = imageToScreen(calib.p2.ix, calib.p2.iy, view);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
      tick(ctx, b, c.accent);
    }
    tick(ctx, a, c.accent);
    ctx.restore();
  }

  if (!points.length) return;
  const screen = points.map((p) => imageToScreen(p.ix, p.iy, view));

  // --- polyline ---
  if (screen.length >= 2) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(78,192,200,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(screen[0].sx, screen[0].sy);
    for (let i = 1; i < screen.length; i++) ctx.lineTo(screen[i].sx, screen[i].sy);
    ctx.stroke();
    ctx.restore();

    // insertion hints at segment midpoints (edit mode only)
    if (editable && state.mode !== 'RUNNING') {
      ctx.save();
      ctx.fillStyle = 'rgba(232,237,233,0.5)';
      for (let i = 1; i < screen.length; i++) {
        const mx = (screen[i - 1].sx + screen[i].sx) / 2;
        const my = (screen[i - 1].sy + screen[i].sy) / 2;
        plus(ctx, mx, my, 4);
      }
      ctx.restore();
    }
  }

  // --- handles ---
  for (let i = 0; i < screen.length; i++) {
    const s = screen[i];
    const selected = i === state.runtime.selectedHandleIndex;
    let ring = c.ink;
    let label = '';
    if (i === pickupIndex) { ring = c.pickup; label = 'P'; }
    if (i === holdIndex && holdIndex !== deliveryIndex) { ring = c.amber; label = 'H'; }
    if (i === deliveryIndex) { ring = c.amber; label = 'D'; }

    ctx.save();
    ctx.beginPath();
    ctx.arc(s.sx, s.sy, selected ? 8 : 6, 0, Math.PI * 2);
    ctx.fillStyle = state.mode === 'RUNNING' ? 'rgba(20,24,26,0.6)' : c.panel;
    ctx.fill();
    ctx.lineWidth = selected ? 3 : 2;
    ctx.strokeStyle = ring;
    ctx.stroke();
    if (label) {
      ctx.fillStyle = ring;
      ctx.font = '700 11px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, s.sx, s.sy - 14);
    }
    ctx.restore();
  }
}

function tick(ctx, p, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function plus(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(232,237,233,0.5)';
  ctx.stroke();
}
