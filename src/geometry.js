// src/geometry.js
// Pure helpers for the three coordinate spaces and route geometry.
// IMAGE space  : source-image pixels (route + rover progress live here)
// SCREEN space : canvas CSS pixels after the view transform (render + input)
// WORLD space  : metres, via `mpp` (metres per pixel) after calibration
//
// All app math should route through these. Avoid ad-hoc transforms elsewhere.

export function screenToImage(sx, sy, view) {
  return { ix: (sx - view.tx) / view.z, iy: (sy - view.ty) / view.z };
}

export function imageToScreen(ix, iy, view) {
  return { sx: ix * view.z + view.tx, sy: iy * view.z + view.ty };
}

export function metersToImagePixels(meters, mpp) {
  return mpp ? meters / mpp : meters;
}

export function imagePixelsToMeters(px, mpp) {
  return mpp ? px * mpp : px;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Cumulative arc-length cache for a polyline, in image-space pixels.
export function buildRouteCache(points) {
  const segmentLengths = [];
  const cumulativeLengths = [0];
  for (let i = 1; i < points.length; i++) {
    const L = dist(points[i - 1].ix, points[i - 1].iy, points[i].ix, points[i].iy);
    segmentLengths.push(L);
    cumulativeLengths.push(cumulativeLengths[i - 1] + L);
  }
  return {
    segmentLengths,
    cumulativeLengths,
    totalLengthPx: cumulativeLengths[cumulativeLengths.length - 1] || 0,
  };
}

// Arc-length (px) at a given vertex index.
export function lengthAtIndex(route, index) {
  const cum = route.cumulativeLengths;
  if (!cum || !cum.length) return 0;
  const i = clamp(index, 0, cum.length - 1);
  return cum[i];
}

// Position + heading at arc-length `s` (px) along the polyline.
export function sampleRoute(route, s) {
  const pts = route.points;
  if (!pts || pts.length === 0) return { ix: 0, iy: 0, headingRad: 0 };
  if (pts.length === 1) return { ix: pts[0].ix, iy: pts[0].iy, headingRad: 0 };

  const cum = route.cumulativeLengths;
  s = clamp(s, 0, route.totalLengthPx);

  let seg = 1;
  while (seg < cum.length - 1 && cum[seg] < s) seg++;

  const a = pts[seg - 1];
  const b = pts[seg];
  const segLen = route.segmentLengths[seg - 1] || 1;
  const t = (s - cum[seg - 1]) / segLen;
  return {
    ix: a.ix + (b.ix - a.ix) * t,
    iy: a.iy + (b.iy - a.iy) * t,
    headingRad: Math.atan2(b.iy - a.iy, b.ix - a.ix),
  };
}

// Distance from point P to segment AB (image space). Returns nearest point too.
export function pointSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy || 1;
  let t = ((px - ax) * vx + (py - ay) * vy) / len2;
  t = clamp(t, 0, 1);
  const qx = ax + vx * t;
  const qy = ay + vy * t;
  return { d: Math.hypot(px - qx, py - qy), t, qx, qy };
}

// Fit-and-centre an image into a stage.
export function fitView(imgW, imgH, stageW, stageH) {
  const z = Math.min(stageW / imgW, stageH / imgH) || 1;
  return {
    z,
    tx: (stageW - imgW * z) / 2,
    ty: (stageH - imgH * z) / 2,
  };
}
