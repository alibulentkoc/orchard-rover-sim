// src/io/mission.js
// Save / load a mission as JSON. Durable mission data only — never image bytes.

export function serializeMission(state) {
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    background: {
      kind: state.background.kind,
      ref: state.background.ref,
      mpp: state.background.mpp,
      widthPx: state.background.widthPx,
      heightPx: state.background.heightPx,
      mapRef: state.background.mapRef || null,
    },
    field: {
      boundary: (state.field?.boundary || []).map((p) => ({ ix: round(p.ix), iy: round(p.iy) })),
    },
    view: {
      tx: round(state.view.tx),
      ty: round(state.view.ty),
      z: round(state.view.z),
    },
    route: {
      points: state.route.points.map((p) => ({ ix: round(p.ix), iy: round(p.iy) })),
      pickupIndex: state.route.pickupIndex,
      deliveryIndex: state.route.deliveryIndex,
      holdIndex: state.route.holdIndex,
      holdIsCustom: state.route.holdIsCustom,
    },
    rover: {
      speedMps: state.rover.speedMps,
      drainPerMeter: state.rover.drainPerMeter,
      cropMeters: state.rover.cropMeters,
    },
  };
}

export function downloadMission(state) {
  const data = serializeMission(state);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = `mission-${data.background.ref || 'orchard'}-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function parseMissionFile(file) {
  const text = await file.text();
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!m || typeof m !== 'object') throw new Error('Mission file is empty or malformed.');
  if (m.version !== 1) throw new Error(`Unsupported mission version: ${m.version}.`);
  if (!m.background || !m.route || !Array.isArray(m.route.points)) {
    throw new Error('Mission file is missing background or route data.');
  }
  return m;
}
