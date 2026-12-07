# Test results — 0.21.0 (2026-12-07)

## Automated tests (`npm test`, Node 22, Linux)

All 15 suites passed: 644 `ok` checks, about 67 s.

| Suite | Covers |
|---|---|
| core | Geometry kernel: shells, text, cache vs clean rebuild, exports, imprint, 3MF import |
| electronics | Network model, circuit simulator |
| homelab | Hardware, OS, workloads, power, racks |
| missions | Homelab lessons solvable (incl. by typed terminal commands) |
| house | House plan, cable runs, Wi-Fi estimate |
| cabling | Cable numbering, schedule, routing |
| scan | Net scan, discovery, packet capture |
| jobs | 23 installer jobs solvable |
| power | AC/DC solver, protection, control, generator changeover, solar |
| powermissions | 19 panel missions well formed, unsolved at start, solvable |
| calc | 23 calculators against hand-worked values |
| products | 365 built-in products valid and labelled; search, compare, saved, user / verified rules, supplier import, BOM |
| project | File migration (format 0/1 → 2), refusal of newer files, metadata bounds, whole-project parts list, CSV |
| cadlessons | 11 lessons well formed, unsolved at start, solvable; checks use kernel size / volume / failures |
| aiops | AI operation validation, apply-to-copy, refusal of unsafe names / expressions / references |

## UI tests (Playwright, Chromium, development bundle)

- Every section page draws with no page errors.
- A calculator gives results.
- Library search, compare and place into a design work.
- Keys typed on a page do not trigger CAD tools.
- My Projects shows the details form and the whole-project parts list for the homelab and panel
  examples.
- The first 3D design lesson finishes with the real geometry kernel and awards XP.
- AI panel, with the IPC reply stubbed in the test harness only:
  - shows the proposal with a kernel check;
  - Apply builds a 60 × 40 × 20 mm box;
  - hollowing it in a second request gives 11 712 mm³;
  - Undo restores 48 000 mm³.
- The browser preview correctly reports that the assistant needs the desktop app.

## Packaged app (`dist/win-unpacked/resources/app.asar` from the release build, Electron 45, Linux, xvfb)

- The app starts with the navigation rail.
- All eight sections open.
- The CAD lesson completes with the kernel.
- The panel example opens in the 3D cabinet and returns to 2D.
- AI IPC:
  - status reports no key;
  - Ask without a key returns "No API key set";
  - an invalid key is refused;
  - no method returns the key.
- The backups list works.
- No page or console errors.

## Windows EXE

- `dist/LinesCAD-0.21.0-portable.exe` was built by electron-builder 26 (portable, x64, unsigned):
  115 790 540 bytes, SHA-256 `c76aeca495152f7784adc79d6e504386ab8ebc38f0d4167eb8ad090004cfa1b0`.
- **Not run on Windows in this build.** It contains the same `app.asar` that was tested above.
  It has not been started on a Windows machine, and the update-and-restart path has not been
  exercised for this version.
- **Not tested against the real Claude API.** No key was used in testing: a dummy key gets a real
  "key rejected" answer from the API, but a full Ask → answer round trip was not run.
