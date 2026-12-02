# LinesCAD — notes for Claude Code

A Windows desktop parametric CAD app (Fusion-style sketch → extrude workflow) for designing 3D-printable parts. Product of Lines Dev Ltd. Deliverable: a **single portable Windows EXE** (no local web server, no browser tab).

## Stack
- **Electron** shell, packaged with electron-builder `portable` → `dist/LinesCAD-<version>-portable.exe`
- **replicad** + **replicad-opencascadejs** (OpenCascade B-rep kernel, WebAssembly) in a module Web Worker
- **Three.js** viewport (own Z-up turntable camera, orthographic)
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
- `src/ui/main.js` — App: state, undo/redo (doc JSON snapshots), edit sessions (working copy + local undo; OK commits, Cancel restores), ribbon, history tree, feature dialogs, sketch mode, files, keyboard.
- `src/ui/viewport.js` — scene, body/edges, face/edge picking + highlight, sketch-plane grid/overlay. `camera.js` — controller. `sketch.js` — drawing tools. `forms.js` — declarative property forms (dimension fields accept arithmetic, e.g. `20/2+3`, `1in`). `expr.js`, `icons.js`.
- `app/index.html`, `app/style.css` — page + theme (generated files in `app/` are git-ignored).
- `build/icon.png` — app icon (electron-builder converts it to .ico).

## Core behaviour worth knowing
- Doc: `{ features: [...], rollback: null|index }`. Per-feature cache keyed by a hash chained over features[0..i]; editing feature k recomputes k..end only (late edit ≈ 0.2 s vs ≈ 7.5 s cold for the test doc).
- Cached bodies must never be consumed: replicad's `translate/rotate/mirror` delete `this`, so those always run on `clone()`. Booleans/fillet/shell don't consume inputs.
- Faces are re-matched by centre + normal, edges by midpoint (stand-ins for persistent naming). `faceNormal()` never throws (a full cylinder's centre of mass is on its axis, where OpenCascade's projection raises — this was the real cause of the old "Shell failed").
- Shell: OpenCascade sometimes returns the input unchanged instead of failing (e.g. opening a face bordered by fillets smaller than the wall); detected by volume and reported with a hint. Fillet radius < wall thickness next to the opened face is a genuine kernel limit.
- While a fillet/chamfer/shell dialog is open the view shows the body *before* the feature so edges/faces can be picked; "Preview result" shows the outcome.
- The time in the full test doc is mostly the deliberately impossible "fillet all, r=50" (~4.5 s) and the mirror fuse (~2 s), not text.

## Testing
- `npm test` — core assertions (shell regression cases, text outlines, cache correctness vs clean rebuild, exports).
- The UI was exercised with Playwright in Chromium (static server over `app/`; without `window.lcad` the renderer falls back to downloads/file picker) and in Electron via Playwright `_electron` under `xvfb-run`, including the packaged `app.asar`.

## Not done / next
- Real sketch constraint solver (e.g. port SolveSpace), dragging sketch geometry, sketch-on-sketch snapping beyond centres/vertices.
- Assemblies / multiple bodies; persistent topological naming.
- Code signing (portable EXE is unsigned → SmartScreen warning on first run).
- LGPL note: OpenCascade is LGPL-2.1; the wasm ships as a separate file inside app.asar and its licence is shown in About. Get a proper review before commercial release.
