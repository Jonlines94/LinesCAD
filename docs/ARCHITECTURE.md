# Architecture

## Processes and security

```
Electron main (main.js)                Renderer (app://lcad/, sandboxed)          Worker
- app:// protocol, path-safe           - UI (src/ui/*), no Node                    - OpenCascade (wasm)
- files: open / save / export          - window.lcad bridge only (preload.cjs)     - rebuild / export /
- backups, recent, autosave                                                          interference
- updater (SHA-256 + size check)
- link opening (https only, confirm)
- AI requests (key in safeStorage)
```

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; the renderer only sees the
  functions `preload.cjs` exposes, each passing plain strings / objects to `ipcRenderer.invoke`.
- Navigation away from `app://lcad/` is blocked; `window.open` and link clicks go through
  `askOpenLink`: https only, no credentials in the URL, ≤ 2048 chars, native confirmation dialog,
  then `shell.openExternal`.
- AI IPC handlers check that the sender frame is `app://lcad/`. The Anthropic API key is encrypted
  with `safeStorage` (Windows DPAPI) into `userData/ai-key.bin`; it is never returned to the
  renderer (status shows only the last four characters). If the OS cannot encrypt, the key is not
  stored at all.
- The backup IPC (`lcad:backup-original`) only copies files the user opened in this session.

## Source layout

| Area | Files |
|---|---|
| Geometry kernel (pure) | `src/core/build.js`, `solver.js`, `sketchgeo.js`, `expr.js` |
| CAD UI | `src/ui/main.js` (App), `extras.js`, `tools.js`, `viewport.js`, `camera.js`, `sketch.js`, `render.js`, `forms.js` |
| App shell (8 sections, pages) | `src/ui/shell.js` |
| Calculators (pure) | `src/core/calc.js` — `CALCULATORS` registry, `runCalc(id, values)`; each has inputs, outputs and a written method |
| Product library | `src/core/products.js` (engine: validation, search, compare, saved, supplier import, BOM totals), `src/ui/productsrc.js` (built-in providers) |
| Projects | `src/core/project.js` (file format 2, migration, metadata), `src/ui/projectbom.js` (whole-project parts list) |
| Network / homelab | `netmodel.js`, `homelab.js`, `labnet.js`, `labcli.js`, `labui.js`, `labacademy.js`, `labmissions.js`, `labjobs.js`, `labscan.js`, `labtools.js`, `labthermal.js`, `rack3d*.js`, `housemodel.js`, `labhouse.js`, `house3d.js`, `cabling.js`, `labdesk.js` |
| Circuits | `circmodel.js`, `electronics.js`, `elecart.js` |
| Power panels | `powerparts.js` (catalogue tree), `powersim.js` (AC/DC solver, protection, control logic, generators, solar), `powerui.js`, `powermissions.js` + `powermissions2.js` (19 missions), `powermisui.js`, `cab3d.js` (3D cabinet) |
| Academy | `cadlessons.js` + `cadlessonui.js` (3D design lessons), XP tiers in `shell.js` (`TIERS`, `academyStats`) |
| AI assistant | `src/core/aiops.js` (schema, validation, apply-to-copy), `src/main/ai.js` (Claude API call), `src/ui/aiassist.js` (panel) |

App features are installed onto `App.prototype` (`installExtras`, `installTools`, `installShell`,
`installCadLessons`, `installAiAssistant`), so each area stays in its own module.

## Data

- Project file `.lcad` (format 2): `{ app, format, version, saved, doc, versions }`. `doc` holds the
  CAD features, parameters, annotations, `electronics` (`network`, `circuit`, `power`) and
  `project` metadata (id, title, client, site, notes, tags, kind). Every edit goes through
  `app.commit()` (undo stack, autosave, dirty flag). Opening an older file migrates it in memory,
  copies the original next to it once (`… (format N backup).lcad`) and marks the project unsaved.
  Files from a newer format are refused with a message.
- Before a save overwrites a file, the previous file is copied to `userData/backups` (last 10 per
  project; listed on My Projects).
- Per-computer data in localStorage: settings (`lcad.settings`), learning progress
  (`linescad.labProgress`, `linescad.powerProgress`, `linescad.cadProgress`), product library
  (`linescad.products`), panel widths.

## Product data rules

Every product carries `source`: `verified` (needs an https datasheet link and a checked date),
`supplier` (imported catalogue — imports can never claim verified), `user`, or `estimate`
(built-in generic parts with typical figures). The parts list totals priced lines only and
counts unpriced lines; nothing is guessed.

## AI assistant flow

1. The panel sends the request and a compact design summary (names, sizes, bounds; no ids, no
   blobs) to main → Claude (`claude-opus-5-5`, structured JSON output against
   `RESPONSE_SCHEMA`, server-side refusal fallback enabled).
2. `applyOps` validates every operation (names, expressions limited to numbers, operators and
   known parameters, references) and applies them to a **copy** of the doc.
3. The kernel rebuilds the copy; failures are listed. The user sees the change list and presses
   Apply (one undo step) or Discard. Undo reverts it.

## Offline-first sharing

No account or server is needed: projects are single files, product lists can be shared as a JSON
pack (Library → Share my products) and imported by anyone (labelled supplier, never verified),
supplier catalogues import from CSV / JSON.
