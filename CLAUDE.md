# LinesCAD — notes for Claude Code

A Windows desktop parametric CAD app (Fusion-style sketch → extrude workflow) for designing 3D-printable parts. Product of Lines Dev Ltd. Deliverable: a **single portable Windows EXE** (no local web server, no browser tab).

## Stack
- **Electron** shell, packaged with electron-builder `portable` → `dist/LinesCAD-<version>-portable.exe`
- **replicad** + **replicad-opencascadejs** (OpenCascade B-rep kernel, WebAssembly) in a module Web Worker
- **Three.js** viewport (own Z-up turntable camera, orthographic or perspective; studio environment lighting)
- **esbuild** bundles renderer + worker into `app/` (`scripts/bundle.mjs`)
- Units: millimetres. World is **Z-up**.

## Commands
```
npm install
npm test          # geometry core (Node, ~45 s)
npm start         # dev bundle + run the app
npm run dist      # production bundle + dist/LinesCAD-<version>-portable.exe
```
All npm packages are devDependencies on purpose: everything is bundled into `app/`, so electron-builder ships no node_modules (app.asar ≈ 25 MB).

## Layout
- `main.js` — Electron main. Privileged `app://lcad/` protocol serving `app/` (asar-aware, path-traversal safe), window, IPC (open/save `.lcad`, export save dialog, dirty flag → native "Save changes?" prompt on close, F12 devtools), single-instance + `.lcad` path from argv, SwiftShader fallback switch for GPU-less PCs.
- `preload.cjs` — `window.lcad` bridge (contextIsolation, sandbox, no Node in page).
- `src/core/build.js` — geometry core (pure ES module; used by the worker and the Node tests).
- `src/worker.js` — loads wasm + font via fetch, handles `rebuild` (optional `mesh:false` for status-only) and `export`, transfers typed arrays; skips re-meshing when the body key is unchanged.
- `src/ui/extras.js` — v0.2 features installed onto App.prototype: welcome screen + crash recovery, autosave, command palette (Ctrl+K), shortcuts (?), settings (bed size etc., localStorage), parameters dialog (renames propagate), appearance, STEP/STL import, measure, section/overhang panel, on-canvas sketch dimensions, history drag-reorder, PNG export. `examples.js` — built-in example docs (also tested in `npm test`).
- `src/ui/main.js` — App: state, undo/redo (doc JSON snapshots), edit sessions (working copy + local undo; OK commits, Cancel restores), ribbon, history tree, feature dialogs, sketch mode, files, keyboard.
- `src/ui/viewport.js` — scene, body/edges, face/edge/vertex picking + highlight, visual styles, section (clip plane + back-face cap), overhang colouring, print bed, measure overlay, screen-space labels, ViewCube (CSS 3D), sketch-plane grid/overlay. `camera.js` — controller. `sketch.js` — drawing tools. `forms.js` — declarative property forms (dimension fields accept arithmetic, e.g. `20/2+3`, `1in`). `expr.js`, `icons.js`.
- `app/index.html`, `app/style.css` — page + theme (generated files in `app/` are git-ignored).
- `build/icon.png` — app icon (electron-builder converts it to .ico).

## Core behaviour worth knowing
- Doc: `{ features, rollback, params: [{name, expr, comment}], blobs: {id: {format, name, data(base64)}}, appearance: {color} }`. Any numeric value may be an expression string evaluated with the params scope (`src/core/expr.js`, no eval). Per-feature cache keyed by a hash chained over features[0..i]; editing feature k recomputes k..end only (late edit ≈ 0.2 s vs ≈ 7.5 s cold for the test doc).
- Cached bodies must never be consumed: replicad's `translate/rotate/mirror` delete `this`, so those always run on `clone()`. Booleans/fillet/shell don't consume inputs.
- Faces are re-matched by centre + normal, edges by midpoint (stand-ins for persistent naming). `faceNormal()` never throws (a full cylinder's centre of mass is on its axis, where OpenCascade's projection raises — this was the real cause of the old "Shell failed").
- Shell: OpenCascade sometimes returns the input unchanged instead of failing (e.g. opening a face bordered by fillets smaller than the wall); detected by volume and reported with a hint. Fillet radius < wall thickness next to the opened face is a genuine kernel limit.
- While a fillet/chamfer/shell dialog is open the view shows the body *before* the feature so edges/faces can be picked; "Preview result" shows the outcome.
- The time in the full test doc is mostly the deliberately impossible "fillet all, r=50" (~4.5 s) and the mirror fuse (~2 s), not text.

## Testing
- `npm test` — core assertions (shell regression cases, text outlines, cache correctness vs clean rebuild, exports).
- The UI was exercised with Playwright in Chromium (static server over `app/`; without `window.lcad` the renderer falls back to downloads/file picker) and in Electron via Playwright `_electron` under `xvfb-run`, including the packaged `app.asar`.

- v0.3 print tools: `hole` (presets in `HOLE_PRESETS`/`holeSpec` in build.js: clearance, counterbore, countersink, heat-set insert, tapped; positions are `{p,n}` clicked on planar faces, snapped to circle/face centres), `place` (lay a face on the bed + centre), `split` (plane cut; keep lower/upper/both — a Z cut lays the halves side by side). Status-bar print estimate (grams/cost/time from area × shell + infill; Settings → filament). Send to slicer: IPC `lcad:open-in-slicer` writes a temp 3MF and opens it with the configured program or the OS .3mf association. Named versions live in the .lcad file's top-level `versions` array (not in `doc`, so undo stays light).
- Main process keeps `recent.json` and `autosave.json` in userData (IPC `lcad:recent`, `lcad:autosave`, `lcad:recovery`).

- v0.4: sketch polylines carry `bulges` {segIndex: tan(sweep/4)} for arcs and `radii` {vertexIndex: r} for rounded corners; `open: true` makes a path (never a region; used by Sweep). Constraint solver `src/core/solver.js` (min-norm Gauss–Newton, refs `{s, p|'c'}` / `{s, e}` / `{s}`), stored in `sketch.constraints`; the editor solves into the doc live and the kernel re-solves a copy on rebuild (so parameter-driven dimensions update). `sweep` (profile sketch origin placed on the path start; hollow profiles = outer sweep minus inner sweeps — the profile X axis must run along the path-sketch normal or OpenCascade's boolean fails), `thread` (ISO coarse table `THREAD_SIZES`; helical groove cut by genericSweep along makeHelix; groove vertices must not sit exactly on the cylinder or the cut silently does nothing), op `new` → compound of separate solids (`solidsOf`), `move.body` index, split 'both' → two bodies, per-body export (`opts.body`) and multi-object 3MF named from `doc.bodyNames`.
- v0.5: sketch geometry helpers in `src/core/sketchgeo.js` (spline → Bézier, segment intersections, trim/extend, loop chaining). New shape kinds: `spline {points, open?}` (Catmull–Rom through the points), `offset {src, dist}` (follows its source), `proj {ref}` (body edge re-resolved on every rebuild); any shape can be `construction`. Open paths that meet end to end form regions (so trimmed outlines still extrude). Solver adds tangent (line–circle, circle–circle, line–line at a shared vertex) and concentric. Face/edge refs now also store type `t` and, for edges, the adjacent-face signature `adj`; matching tries position first, then topology (survives earlier dimension changes). `joint` feature: rigid / revolute / slider between two solids of the compound (connectors from picked flat or cylindrical faces; result `info.axis` drives the client-side animation via `vp.setBodyMotion`). Worker `interference` message returns overlapping solid pairs with volumes.
- v0.5.1: extrude dialog shows a draggable direction arrow (`vp.setManipulator`, drag snaps 0.5 mm, Shift 0.1, Alt free) with a live value label; a face sketch extruded into its body switches Join→Cut automatically unless the user picked the operation; join/cut that changes nothing warns (`combineChecked`). In dialogs the camera only zooms out to keep old + new result framed (never re-centres on each change, never during a drag). Ground grid is drawn first and opaque so bodies hide it (parts below Z=0 included). Display tessellation ≈4.6° per facet.
- v0.5.2: Measure has Tape (default) and Object modes. Tape (`tapeSnap`/`vp.snapPoint`): corner > marker / line midpoint / circle centre (`edgeInfo.c`, circumcentre) within 10 px > point on edge > exact face point > zoom-adaptive grid on the ground (or the previous point's level; Alt = free). Chained points, typed length + Enter measures out along the cursor direction and leaves a marker; Shift / X Y Z axis lock. Works with no body. Camera keeps its visible width when a side panel opens/closes (`CameraController.resize`).
- v0.6: light theme by default (CSS variables in `:root`, dark in `:root[data-theme="dark"]`; viewport `THEMES` + `vp.setTheme`, Settings → Theme light/dark/system). Floor: zoom-adaptive grid (`_updateGrid`: minor step 0.1/1/10/100/1000 mm, major ×10, centred on the camera target, faded edge), dimmed negative axes, opaque bed plate + outline + build-volume frame, VSM contact shadow (shadow-only light, `shadowMap.autoUpdate=false`, refreshed in `_updateShadow` on mesh change).
- Updater (v0.6): main process checks `download/latest.json` on GitHub (`{version, url, sha256, size, notes, page}`; override with env `LCAD_UPDATE_FEED`) 5 s after start and every 6 h (Settings → autoUpdate, "Skip this version" stores `settings.skipVersion`), plus Help → Check for updates. Install & restart downloads with `net.fetch` to temp, verifies SHA-256 + size, writes a detached `apply-update.cmd` that waits for the portable EXE lock, copies the new EXE (versioned file name → new versioned name and the old one deleted; renamed EXE → replaced in place), starts it. Only in the portable EXE (`PORTABLE_EXECUTABLE_FILE`); elsewhere the banner links to the download page. **Releasing**: build, put the EXE in `download/` (LFS), update `download/latest.json` (sha256/size of that exact file) in the same push. The repo must stay public for the feed/EXE to be reachable without a token.
- Code signing: `npm run dist:signed` (see SIGNING.md) — electron-builder signs when CSC_LINK/CSC_KEY_PASSWORD or Azure Trusted Signing env vars are set.

## Not done / next
- Splines cannot be trimmed (trim works on lines, arcs, circles, rectangles, polygons, slots, paths).
- Draft, sheet metal, timeline-style history with drag-to-rollback.
- Joints are kinematic placement only: no contact/collision solving, no multi-joint chains solved together (each joint moves one body, in history order). Topological naming is a matching heuristic, not a full OCAF-style naming service.
- The shipped EXE is unsigned until a certificate is bought (SmartScreen warning on first run).
- LGPL note: OpenCascade is LGPL-2.1; the wasm ships as a separate file inside app.asar and its licence is shown in About. Get a proper review before commercial release.
