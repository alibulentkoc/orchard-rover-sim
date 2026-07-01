// src/render/palette.js
// Canvas can't read CSS variables directly, so resolve them once from :root.
// Keeps the single colour source of truth in styles.css.

const FALLBACK = {
  '--ink': '#e8ede9',
  '--muted': '#8a9a93',
  '--nominal': '#6fbf8e',
  '--amber': '#e8a13a',
  '--fault': '#e5564b',
  '--accent': '#4ec0c8',
  '--panel': '#1b2124',
  '--line': '#2f393d',
  '--pickup': '#6fbf8e',
};

let cache = null;

export function palette() {
  if (cache) return cache;
  const cs = getComputedStyle(document.documentElement);
  cache = {};
  for (const k of Object.keys(FALLBACK)) {
    const v = cs.getPropertyValue(k).trim();
    cache[k.slice(2)] = v || FALLBACK[k];
  }
  return cache;
}
