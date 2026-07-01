// src/render/rover.js
// Rover marker (redrawn every animation frame) + the camera crop panel.

import { sampleRoute, imageToScreen, clamp } from '../geometry.js';
import { palette } from './palette.js';

const STATE_COLORS = {
  EN_ROUTE: 'nominal',
  RETURNING: 'accent',
  AWAITING_AUTHORIZATION: 'amber',
  DELIVERING: 'amber',
  HOLD: 'muted',
  FAULT: 'fault',
  COMPLETE: 'nominal',
  IDLE: 'muted',
};

export function drawRover(ctx, state, vp) {
  ctx.clearRect(0, 0, vp.w, vp.h);
  const route = state.route;
  if (!route.points.length) return;

  const r = state.rover;
  const c = palette();
  const pose = sampleRoute(route, clamp(r.progressPx, 0, route.totalLengthPx));
  const s = imageToScreen(pose.ix, pose.iy, state.view);
  const color = c[STATE_COLORS[r.state] || 'nominal'];

  // pulsing halo while waiting for authorization
  if (r.state === 'AWAITING_AUTHORIZATION') {
    const t = (Math.sin(performance.now() / 320) + 1) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(s.sx, s.sy, 16 + t * 10, 0, Math.PI * 2);
    ctx.fillStyle = withAlpha(color, 0.12 + t * 0.12);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(s.sx, s.sy);
  ctx.rotate(r.headingRad);

  // body
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(-7, 7);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-7, -7);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(8,12,12,0.9)';
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // centre dot
  ctx.save();
  ctx.beginPath();
  ctx.arc(s.sx, s.sy, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = '#0b0f0f';
  ctx.fill();
  ctx.restore();
}

// Top-down camera crop of the same aerial image around the rover.
export function drawCamera(ctx, state, vp) {
  const c = palette();
  ctx.clearRect(0, 0, vp.w, vp.h);
  ctx.fillStyle = '#0c0f10';
  ctx.fillRect(0, 0, vp.w, vp.h);

  const bg = state.background;
  const route = state.route;
  if (!bg.image || !route.points.length) {
    ctx.fillStyle = c.muted;
    ctx.font = '11px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('no signal', vp.w / 2, vp.h / 2);
    return;
  }

  const r = state.rover;
  const pose = sampleRoute(route, clamp(r.progressPx, 0, route.totalLengthPx));
  const mppEff = bg.mpp || 0.1;
  const cropPx = clamp(r.cropMeters / mppEff, 24, Math.max(bg.widthPx, bg.heightPx));

  let sx0 = pose.ix - cropPx / 2;
  let sy0 = pose.iy - cropPx / 2;
  sx0 = clamp(sx0, 0, Math.max(0, bg.widthPx - cropPx));
  sy0 = clamp(sy0, 0, Math.max(0, bg.heightPx - cropPx));

  ctx.save();
  // heading-up: rotate the crop so the rover faces the top of the panel
  ctx.translate(vp.w / 2, vp.h / 2);
  ctx.rotate(-r.headingRad - Math.PI / 2);
  const scale = Math.max(vp.w, vp.h) / cropPx * Math.SQRT2;
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(
    bg.image,
    sx0, sy0, cropPx, cropPx,
    -cropPx / 2, -cropPx / 2, cropPx, cropPx,
  );
  ctx.restore();

  // reticle + rover footprint
  ctx.save();
  ctx.strokeStyle = withAlpha(c[STATE_COLORS[r.state] || 'nominal'], 0.9);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(vp.w / 2, vp.h / 2, 9, 0, Math.PI * 2);
  ctx.moveTo(vp.w / 2, vp.h / 2 - 14);
  ctx.lineTo(vp.w / 2, vp.h / 2 - 4);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(232,237,233,0.18)';
  ctx.strokeRect(0.5, 0.5, vp.w - 1, vp.h - 1);
  ctx.restore();
}

function withAlpha(hex, a) {
  const h = hex.replace('#', '');
  const n = h.length === 3
    ? h.split('').map((x) => x + x).join('')
    : h;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}
