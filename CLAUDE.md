# LinesCAD — handoff for Claude Code

A Windows desktop parametric CAD app (Fusion-style sketch → extrude workflow) for designing 3D-printable parts. Product of Lines Dev Ltd. Deliverable: a **single portable Windows EXE** (no local web server, no browser tab).

## Stack (decided)
- **Electron** (desktop shell, packaged with electron-builder `portable` target → one `LinesCAD.exe`)
- **replicad** + **replicad-opencascadejs** (OpenCascade B-rep kernel in WebAssembly — same kernel family as FreeCAD)
- **Three.js** for the viewport
- **esbuild** to bundle renderer + Web Worker
- Units: millimetres. World is **Z-up**.

## What exists and works
- `src/core/build.js` — the geometry core (pure ES module, no DOM). **Tested and working** via `npm test` (`test/core.test.mjs`):
  - Document model: `{ features: [...], rollback: null|index }`, rebuilt from scratch on every change
  - Sketch shapes: rect (with corner radius), circle, polygon, slot, polyline, text (DejaVu Sans Bold in `assets/`), each `op: 'add'|'cut'` and optional linear/circular pattern
  - Sketch planes: XY / XZ / YZ with offset, or **on a face** (stored as point+normal, re-matched each rebuild so it follows parametric changes — verified)
  - Features: extrude (distance / reverse / symmetric / through-all; join / cut / intersect), revolve, fillet, chamfer (all edges or picked edges, matched by edge midpoint), shell (picked faces), primitives (box / cylinder / sphere), mirror, move/rotate
  - Per-feature error capture (a failing feature is flagged, rebuild continues), rollback marker
  - `meshBody()` → triangles + edges + face/edge index maps for picking, bounds, volume
  - Export: binary STL, 3MF (own zip writer, welded vertices), STEP

## Known issues to fix first
1. **Text outline display:** `sketchShapeLines()` returns 0 lines for `text` shapes (`.face()` on a multi-face sketch). Use `sketchOnPlane(...)` → iterate sketches / use compound edges instead.
2. **Shell failed** in the test doc (after a text pocket + fillets). It's probably a kernel limitation with that geometry; test shell on a simple box to confirm it works, and give the user a clear message when it fails.
3. **Rebuild is slow (~8 s for the full test doc)**, mostly the text and the large boolean chain. Add per-feature caching: cache the body after each feature keyed by a hash of features[0..i], and only rebuild from the first changed feature. Also run the rebuild in a Web Worker so the UI never freezes.
4. Kernel exceptions come through as opaque `WebAssembly.Exception`; `wrap()` turns them into a friendly message.

## Still to build
- `main.js` (Electron main): register privileged `app://` protocol serving `app/` (so the worker can fetch the .wasm), window, IPC for open/save project (`.lcad` JSON), export save dialogs, unsaved-changes prompt on close, F12 devtools.
- `preload.cjs`: contextBridge API.
- `app/index.html` + `src/ui/*` (bundled to `app/`):
  - Worker (`src/worker.js`): loads OC wasm + font, handles `rebuild` / `export` messages, transfers typed arrays back.
  - Viewport: Three.js, Z-up, grid on XY, axes, orbit (left rotate / right pan / wheel zoom; in sketch mode left = draw, middle = pan), view buttons (Top/Front/Right/Iso/Fit), body mesh + edge lines, face/edge raycast picking with highlight.
  - Ribbon toolbar: New/Open/Save/Undo/Redo | Sketch, Extrude, Revolve, Fillet, Chamfer, Shell, Mirror, Box/Cylinder/Sphere | Export STL/3MF/STEP.
  - Sketch mode: camera faces plane; tools Select, Polyline, 2-point Rect, Centre Rect, Circle, Polygon, Slot, Text; grid snap (1 mm default); Hole (cut) toggle; property panel with typed dimensions per shape; Finish Sketch.
  - Left browser = feature history (edit, suppress, delete, roll back to here, error/warning icons).
  - Right panel = feature dialogs with live preview (edit a working copy, OK commits to undo stack, Cancel restores).
  - Status bar: body size X×Y×Z, volume, estimated PLA weight (1.24 g/cm³, solid).
  - Undo/redo = stack of doc JSON snapshots. Ctrl+Z/Y/S/O/N shortcuts.
- Later (not v1): real sketch constraint solver (e.g. port SolveSpace's), sketch dragging, assemblies.

## Build the EXE
```
npm install
npm test          # geometry core
npm start         # run the app
npm run dist      # → dist/LinesCAD <version>.exe (portable)
```
Licences: OpenCascade (LGPL-2.1 via replicad-opencascadejs), DejaVu fonts (free licence, see `assets/`). Include a licences/About screen.
