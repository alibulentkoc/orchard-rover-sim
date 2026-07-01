// src/render/background.js
// Draws the aerial image. Cheap-but-not-free, so the main loop only calls this
// when the bg layer is marked dirty (load / pan / zoom / resize).
// The 2D context is pre-scaled by devicePixelRatio, so we draw in CSS pixels.

export function drawBackground(ctx, state, vp) {
  ctx.clearRect(0, 0, vp.w, vp.h);
  const bg = state.background;
  if (!bg.image) return;

  const { tx, ty, z } = state.view;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bg.image, tx, ty, bg.widthPx * z, bg.heightPx * z);
}
