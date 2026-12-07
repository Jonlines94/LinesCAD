# Building LinesCAD

## Requirements

- Node.js 20 or newer (22 used for the release builds) and npm.
- To produce the Windows EXE: Windows, macOS or Linux. electron-builder downloads the Windows
  Electron runtime itself; the portable target builds on Linux without Wine (the EXE is unsigned).
- About 2 GB of free disk for `node_modules` and the Electron download.

## Commands

```bash
npm install
```

```bash
npm test
```

```bash
npm start
```

```bash
npm run dist
```

- `npm test` — 15 Node test suites (geometry kernel, electronics, homelab, missions, house plan,
  cabling, scanning, installer jobs, power solver, panel missions, calculators, product library,
  project files, CAD lessons, AI operations). About 70 s; the geometry suite is most of it.
- `npm start` — development bundle (with source maps) and run Electron.
- `npm run dist` — production bundle (minified) and `dist/LinesCAD-<version>-portable.exe`.
- `npm run dist:signed` — the same, refusing to build without a signing certificate (SIGNING.md).

## Dependencies

All packages are **devDependencies** on purpose: everything is bundled by esbuild into `app/`,
so electron-builder ships no `node_modules` (app.asar ≈ 27 MB).

| Package | Use | Licence |
|---|---|---|
| electron | Desktop shell | MIT |
| electron-builder | Portable EXE packaging | MIT |
| esbuild | Bundling renderer, worker and the AI main-process module | MIT |
| replicad, replicad-opencascadejs | OpenCascade B-rep kernel (WebAssembly) | MIT / LGPL-2.1 |
| three | 3D viewport, 3D rack, house and cabinet views | MIT |
| @anthropic-ai/sdk | AI design assistant (main process only, bundled to `app/ai-main.cjs`) | MIT |

Licence texts shipped in the app are listed in Help → About.

## What the bundle step produces (`scripts/bundle.mjs`)

| Output | From | Runs in |
|---|---|---|
| `app/renderer.js` | `src/ui/main.js` | Renderer (sandboxed, no Node) |
| `app/worker.js` | `src/worker.js` | Module Web Worker (geometry kernel) |
| `app/ai-main.cjs` | `src/main/ai.js` | Electron main process (loaded on first AI request) |
| `app/*.wasm`, fonts, `app/licenses/` | copied from `node_modules` / `assets` | — |

`app/index.html` and `app/style.css` are source files; the other files in `app/` are generated
and git-ignored.

## Releasing

1. Bump `version` in `package.json`, run `npm test`, `npm run dist`.
2. Copy `dist/LinesCAD-<version>-portable.exe` into `download/` (Git LFS).
3. Update `download/latest.json` with the version, URL, SHA-256 and size of that exact file
   (the in-app updater verifies both) and push both in one commit. The repository must stay
   public for the update feed to be reachable without a token.
