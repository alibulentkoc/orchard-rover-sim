# Orchard Rover Delivery Console

A browser-only, client-side 2D simulation of a human-in-the-loop orchard delivery
rover. Load an aerial orchard image, calibrate its scale, draw a route, and run a
rover that drives to a delivery hold point and **stops until an operator
authorizes** it — with live telemetry, alerts, and a heading-up camera crop.

No backend. No build step. No data leaves your machine.

![Console: stacked map canvases on the left, operator console on the right.](assets/samples/riverside-rows.png)

## Quick start

Because the app uses native ES modules, open it through a local web server (not
`file://`):

```bash
# from the repo root
python3 -m http.server 8000
# then visit http://localhost:8000
```

Any static server works (`npx serve`, `php -S localhost:8000`, the VS Code Live
Server extension, etc.). A sample orchard loads automatically, so the first
screen is already live.

## Controls

**Map**
- **Pan** — drag empty space.
- **Zoom** — mouse wheel; the point under the cursor stays fixed.
- **Upload** your own field — toolbar *Upload image*, or drag an image onto the map.

**Calibration (scale)** — sets metres-per-pixel so physics is metre-true.
- **Reference line** — click two points a known distance apart, then type the real
  length in metres. `mpp = metres / pixelDistance`.
- **Image width** — type the real-world width of the whole image. `mpp = width / imageWidthPx`.
- **Illustrative** — skip calibration. The rover still moves, but distance/ETA
  readouts are labelled *illustrative* because they are not metre-true.

**Route** — in *Edit route* mode:
- Click to add points. The **first** point is the pickup, the **last** is the delivery.
- Drag a handle to move a point.
- Click a segment midpoint (the small `+`) to insert a point.
- Select a handle and press **Delete** to remove it.
- Select a handle and press **Set hold point** to move the authorization hold
  (it defaults to the delivery point).

**Run controls** (operator console)
- **Start** — launch the rover (only when a route is ready).
- **Hold / Resume** — pause and resume motion and the mission clock.
- **Authorize** — lights amber only while the rover is `AWAITING_AUTHORIZATION`;
  the rover will not pass the hold point until you click it.
- **Abort** — sends the rover on a safe return to pickup.
- **Reset** — returns the rover to the pickup and clears transient run state.
- **Time scale** — speeds up or slows down the simulation clock.

## Mission save / load

- **Save** downloads a small JSON file containing the background reference,
  calibration (`mpp`), view transform, route points + indices, and rover settings.
- **Load** restores all of that. Sample-backed missions reload their background
  immediately. **Upload-backed missions** store only a filename reference — you'll
  be prompted to re-attach the local image, after which the route is restored.
- Mission JSON **never** contains image bytes.

## Sample imagery

The orchards in `assets/samples/` are fully synthetic and released under **CC0**
(public domain) — they are not satellite/aerial photos of real places, so they're
safe to redistribute with the repo. Regenerate them anytime:

```bash
python3 tools/make_samples.py   # requires Pillow: pip install pillow
```

`assets/samples/samples.json` records each sample's pixel size and real-world
`mpp`, which is how a sample loads pre-calibrated.

## Privacy

Everything runs locally in your browser. Uploaded images are read via in-memory
object URLs and are never uploaded anywhere. Don't commit your own field images or
saved missions to this repo — see `.gitignore`.

## Project structure

```
index.html              Stage shell + operator console markup
styles.css              Design system; CSS variables are the single colour source
src/
  main.js               Bootstrap: canvas/DPR sizing, input, render loop
  state.js              Single source of truth + pub/sub
  geometry.js           Coordinate spaces + route arc-length helpers
  render/
    background.js        Aerial image layer (redrawn on view/image change)
    route.js             Polyline, handles, markers, calibration overlay
    rover.js             Rover marker (every frame) + camera crop
    palette.js           Reads CSS variables for the canvas
  sim/
    machine.js           dispatch() reducer — the only place modes change
    physics.js           Per-frame motion, battery, ETA; returns sim events
  io/
    imageLoad.js         Local uploads + sample loading
    mission.js           JSON save/load (no image bytes)
  ui/
    hmi.js               Console wiring + telemetry refresh
tools/
  make_samples.py        Regenerates the synthetic sample orchards
```

## Architecture in one breath

The orchard image is the map; the route is geometry stored in **image-space
pixels** against that map; the rover is a stateful agent moving along that
geometry in **world space** (metres, via `mpp`); the console is a control surface
on top. Rendering applies the **screen-space** view transform only when drawing.
Buttons never touch canvases — they dispatch actions into the state machine, which
is the sole mutator of mission/rover mode.

## License

Code and sample assets are released under CC0 / public domain. Use freely.
