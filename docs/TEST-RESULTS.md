# Test results — 0.21.2 (2026-12-08)

## 0.21.21 STL / 3MF imports with several bodies, hollows or gaps

- `npm test`: all suites pass (769 checks). New core test: two cubes in one STL → 2 parts, 2000 mm³;
  a cube with an inner reversed cube → 1 part, hollow, 936 mm³; a box with its top missing → patched,
  1000 mm³.
- The user's Body1.stl (7228 triangles, two closed plates): imports as 2 parts, 214,766 + 175,865 mm³
  (matches the mesh's own signed volumes), screw holes intact, faces merged. Browser (Chromium,
  Playwright): import dialog shows "Imported: 2 parts", Components lists both. No page errors.
- `LinesCAD-0.21.21-portable.exe`: 115820428 bytes, SHA-256 `6212c135353d8982b2366083b860e5793ae2a1de2f5612972a9daf219b76417f`; the packaged app contains the new mesh import. **Not run on Windows.**

## 0.21.20 Drawn shapes join every part they touch

- `npm test`: all suites pass (768 checks). New core test: block + separate cylinder → `touchingParts`
  [[0, 1]]; a rectangle pulled across both, or against the cylinder's side on the block → 1 solid;
  2 mm apart → nothing offered.
- Browser (Chromium, Playwright, real mouse / keyboard): an older-style file (cylinder its own part on a
  block) → "touch but are separate parts · Join them" on load; Join them → 1 component, undo → 2;
  R on the block top running into the cylinder, P 8 → 1 component. Move-onto-block + Keep separate
  (0.21.19) unchanged. No page errors.
- `LinesCAD-0.21.20-portable.exe`: 115817427 bytes, SHA-256 `439a60f0719408b5e58a5dd05ad9d0cedf06011d3bbbb571668211a73395e15d`; the packaged app contains the new join code. **Not run on Windows.**

## 0.21.19 Moved parts join what they touch

- `npm test`: all suites pass (767 checks).
- Core test "a part moved onto another joins it (Move tool)…": cylinder moved onto the top of a
  rounded block → 1 solid, `info.joined` 1, volume unchanged; half sunk into it → 1 solid; 2 mm above
  → 2 solids; without `join` → 2 solids.
- Browser (Chromium, Playwright, real mouse): double-click the cylinder, M, click its base, click the
  block top → one component, toast with Keep separate; Keep separate → two components, the Move step
  without join; undo → joined again. No page errors.
- `LinesCAD-0.21.19-portable.exe`: 115818442 bytes, SHA-256 `312bb2b7ee722667760884bf049135b0f88da531e41884f6705dd04d29749da5`; the packaged app contains the join-on-move code. **Not run on Windows.**

## 0.21.18 Ten new circuit parts

- `npm test`: all suites pass. New electronics checks: 2N3906 high-side switch saturates (Ic 19.0 mA,
  V EB 0.73 V); P-channel MOSFET on with the gate low, off with gate = source; LDR divider 0.19 /
  2.50 / 4.81 V at 0.1 / 10 / 1000 lux; NTC 10k B3950 33.6 kΩ at 0 °C and 3.59 kΩ at 50 °C;
  fuse holds 0.5 A on a 1 A rating, blows on a 5 A fault (DC and after a few ms in real time) and
  clears when replaced; LM7805 4.995 V from 12 V into 100 Ω (350 mW heat), dropout at 6 V in
  (4.00 V out + warning), current limit on 1 Ω, LM7812 12 V; LM358 non-inverting ×2 gives 2.0000 V
  from 1 V and saturates at 7.48 V on 9 V; LDR + op-amp light switch low in the dark, high in the
  light; 50 Hz 12 V peak through a DB107 into 1000 µF and 1 kΩ gives 10.24 V DC; square / triangle /
  sine-with-offset waveforms; SPDT routes COM to A then B; SPICE export (SIN source, PNP / PMOS
  models, bridge as four diodes).
- Browser (Chromium): a sheet using all ten parts in four small circuits simulated with no errors,
  in both the realistic and schematic looks (screenshots checked). Clicking the SPDT moved the lamp
  current from 313 mA to zero; a 5 Ω load blew the 500 mA fuse (regulator output 0 V) and clicking
  the fuse replaced it (4.995 V again). The properties panel of every new part opens with its own
  settings and readings; no page errors.
- `LinesCAD-0.21.18-portable.exe`: 115817133 bytes, SHA-256 `4ee58493c16f36a6e9ad710969a23d1367ba47cb112d0163a870f604c739b2e9`; the packaged app contains the new parts. **Not run on Windows.**

## 0.21.17 Backing recess measured from the surface

- `npm test`: all suites pass; the recess test now checks that the hex pocket and bore are unchanged
  by a Ø20 × 2 recess (exact to 0.05 mm³), and that an 8 mm recess deeper than the pocket swallows it.
- Browser (Chromium): the cone from the bug report (Ø20 → Ø24.5 × 15.5, Ø5 hole, M3 nut pocket
  9 mm deep in the top, 3 mm recess, automatic Ø8.70): the hex pocket stays 9 mm deep from the top
  face with and without the recess; the recess removes the expected ring volume (90.83 mm³ from the
  display mesh vs 90.94 exact); Y-section screenshot shows a 3 mm round seat at the top with the hex
  pocket running 9 mm from the face, then the Ø5 hole; no page errors.
- `LinesCAD-0.21.17-portable.exe`: 115810321 bytes, SHA-256 `4d64b83c8c937f29d384888067144a7f1bc4911f52c15937807e2963629a8e6f`; the packaged app contains the change. **Not run on Windows.**

## 0.21.16 Backing recess, drawing from pocket centres

- `npm test`: all suites pass, including the new core test "backing recess over a hex pocket;
  flat-face opening centres; rims stay drawn" (Ø60 cylinder with an M8 bore and M8 head pocket, with
  and without a Ø20 × 2 recess, exact against the formula to 0.05 mm³; a Ø14 recess is refused; the
  hex pocket opening centre is found at z = 13; every circle edge is drawn; the Hole tool's M3 nut
  pocket takes an automatic recess).
- Browser (Chromium, real mouse): Circle hovering the middle of the hex pocket shows "centre"; the
  circle is drawn on the top face (z = 15), Ø20 exactly at the centre; Push/Pull of the ring down
  2 mm removes 321.94 mm³ (ring area × 2); screenshot checked (round recess with its rim drawn
  round the hex pocket); no page errors.
- `LinesCAD-0.21.16-portable.exe`: 115811393 bytes, SHA-256 `a1aee60770de1cc5d65acfa8b5491bf15b01256a3ff76031554b407b9806d975`; the packaged app contains the change. **Not run on Windows.**

## 0.21.14 Cones, centre holes, hex nut pockets

- `npm test`: all suites pass, including the new core test "cone with a centre hole and hex nut
  pocket; Hole tool nut pocket" (frustum and pointed cone volumes against πh/3·(R²+Rr+r²); cone with
  an M5 hole and M5 nut pocket, and a box with an M3 nut-pocket hole, exact to 0.01 mm³; an M12
  pocket in a Ø10 top is refused).
- Browser (Chromium): Cone button → dialog shows the new fields; choosing M5 hole + M5 pocket shows
  "hole Ø5.5 · hex pocket 8.3 mm across flats × 4.9 mm deep"; Enter commits it. Hole tool with the
  nut type, clicking a box's top face → "Ø 3.4 through · hex pocket 5.8 mm across flats × 2.6 deep";
  screenshot checked (hexagons in the cone top and the box top, no seam lines); no page errors.
- `LinesCAD-0.21.14-portable.exe`: 115809822 bytes, SHA-256 `fc9f01f8ce2cdddd8db041b35b433520d009b7a5ae3e37c09beb4ac313b7944c`; the packaged app contains the change. **Not run on Windows.**

## 0.21.13 Hairline gaps close, open ends shown

- `npm test`: all suites pass, including the new core test "hairline gaps between drawn lines
  close; real gaps are reported as open ends" (an elbow drawn as five separate lines/arcs with
  0.03–0.1 mm misses gives two areas totalling 2628 mm² and extrudes; with a 2 mm gap: no areas,
  two open ends).
- Browser (Chromium, real mouse): the 0.1 mm-gap elbow → Push/Pull hovers an area and a drag makes
  a 13 mm solid; the 2 mm-gap elbow → two red dots on the gap ends and the explanation toast; no
  page errors.
- `LinesCAD-0.21.13-portable.exe`: 115808211 bytes, SHA-256 `4474b885d2908cd4af028ecd5fec1a3003779ed9f27b1290c948d427e3d8073e`; the packaged app contains the change. **Not run on Windows.**

## 0.21.12 Tape snaps to drawn shapes

- `npm test`: all suites pass (no geometry change).
- Browser (Chromium, real mouse) on a ground sketch with a 30×20 rectangle and a Ø20 circle:
  Tape hovering 0.25 mm off the rectangle's top edge lands on it ('on line', y = 10); hovering
  just outside the circle lands exactly on its edge (radius 10.000000); away from shapes it snaps
  to the 1 mm grid; clicking on the rectangle's bottom edge and moving 5 mm away places a guide
  line parallel to it at y = −5; no page errors.
- `LinesCAD-0.21.12-portable.exe`: 115806386 bytes, SHA-256 `5d0d478a673e5684691125ffcdaec047a19246df46858f15b82d8b198fd95440`; the packaged app contains the change. **Not run on Windows.**

## 0.21.11 Snapping to circles, finer drawing steps

- `npm test`: all suites pass (no geometry change).
- Browser (Chromium): `snap()` near a drawn circle lands exactly on its edge; zoomed in to
  ~0.02 mm per pixel the step is 0.1 mm (3.14, −4.27 → 3.1, −4.3); a point 0.2 mm beside a line
  stays there, 0.05 mm off goes onto it; zoomed out the step is the 1 mm Snap setting. Real mouse:
  C on a box's top face, then L started near the circle edge starts exactly on it (radius 10.5,
  whole 0.5 mm steps) and the chain continues; screenshot checked; no page errors.
- `LinesCAD-0.21.11-portable.exe`: 115806918 bytes, SHA-256 `bb1fd47eb67e959375ef8133adb0e78be23db1425abde805de81e6b26cfdad0f`; the packaged app contains the change. **Not run on Windows.**

## 0.21.10 Threads fill the whole hole

- `npm test`: all suites pass. New core test: M4 picked on a Ø10 through hole fills it to Ø3.3
  and the thread runs out at both faces (material in a one-pitch slice at each mouth equals the
  middle to 0.01 mm³); a blind M4 hole runs out at the top only and nothing below the floor is
  cut; a bare M8 shaft runs out at both ends.
- Node checks (not in the suite): left-hand M4, M6 automatic in Ø5, M5 in a sideways hole, M8 on
  a Ø10 shaft (turned to Ø8), M8 shaft standing on a block; every cut removed the expected groove
  volume and gave a valid solid, 1–8 s each.
- Browser (Chromium): the doc with M4 in a Ø10 hole rebuilds with "resized 10 → 3.3, runs out 2";
  screenshot checked (thread to the top face, no plain band).
- `LinesCAD-0.21.10-portable.exe`: 115804526 bytes, SHA-256 `07bd81504a9690e6bad21476d792fffae929a79e95cc8f2f78b8e7cb0a96d8a1`; the packaged app contains the change. **Not run on Windows.**

## 0.21.9 Recess countersinks

- `npm test`: all suites pass. Core: a 2 mm recess removes the cone plus a head-Ø pocket
  (π(R²−r²)·2) to 0.3 % and moves the head plane 2 mm down; one hole's own recess overrides the
  step's while the other hole stays flush; a negative recess is treated as none.
- Browser (Chromium, real mouse and keyboard): Recess field shown; in Push/Pull, hovering the cone
  finds the countersink, dragging in 2 mm recesses only that hole (live), click + typed 1.5 + Enter
  recesses the other, Ctrl+Z takes it back, Esc during a drag puts the hole back; screenshot
  checked.
- `LinesCAD-0.21.9-portable.exe`: 115804398 bytes, SHA-256 `01cb5db74fd88a0405a295a155da4a66a472d48a4d44be6c53b82418e0217eab`; the packaged app contains the change. **Not run on Windows.**

## 0.21.8 Countersinks on angled faces

- `npm test`: all suites pass. New core test on a 30° wedge: a hole square to the slope removes
  exactly the flat-face cone volume (0.3 %); a vertical hole through the slope (oval rim) reports
  30°, and a countersunk-head-shaped solid placed at the expected seat overlaps the part by
  < 0.001 mm³ for both seat options (the same probe overlaps the part without the countersink, so
  the check works); "Below surface" removes more than "At hole centre"; both holes in one step.
- Browser (Chromium, real mouse): clicking the sloped face picks both holes, the status shows
  "30° to the face", the Angled holes switch changes by click, clicking inside the angled hole picks
  its rim, OK commits; screenshot checked.
- `LinesCAD-0.21.8-portable.exe`: 115803670 bytes, SHA-256 `2c6a9f01d317583180be0fc2e8e307253ff39aff4c7763d5eb763146ff68e106`; the packaged app contains the change. **Not run on Windows.**

## 0.21.7 Countersink tool

- `npm test`: all suites pass. New core test: auto sizes (Ø3.4 → M3, Ø4.5 → M4) and a custom 82°
  countersink from the bottom face remove the volume of the cone worked out by hand (frustum minus
  the hole) to 0.3 %; a hole rim made of two half-circle edges gets one cone; a peg's top and base
  are refused alone and skipped with a warning beside a real hole; head smaller than the hole and
  an empty pick give a message.
- Browser (Chromium, real mouse): button shown in Create & Learn; clicking the plate face picks all
  three holes and the status lists M3 / M4 / M5 with head Ø and depth; a second click clears them;
  clicking one rim picks one hole; custom 82° shown; OK commits a working step; screenshot checked.
- `LinesCAD-0.21.7-portable.exe`: 115802131 bytes, SHA-256 `53dda84d0a31edeaf44f8a112a78a782a73b88bd9b0cc808c651728700a55b44`; the packaged renderer contains the tool. **Not run on Windows.**

## 0.21.6 Satellite / backup lines and future-proof check

- `npm test`: all suites pass, including the new `test/wan.test.mjs` (part flags; line order;
  PC online through the dish with more latency than fibre; dish down → failover to 4G marked as
  backup; outage shown as information; both lines down → offline; a plain router with two lines is
  flagged and goes offline with the dish down; CGNAT port-forward warning, none on fibre; traceroute
  shows the satellite hop; future-proof suggestions) and the new job `job-rural` in
  `test/jobs.test.mjs` (starts unsolved 0/7, solved by the steps its hints give).
- Browser (Chromium): the new parts place, the Internet line properties show Line / Status and the
  CGNAT note, Check lists the future-proof items, no console errors.
- `LinesCAD-0.21.6-portable.exe`: 115802858 bytes, SHA-256 `7b46bc3c29b7e774d75edb70b6ac76405795ee60eeace0c6455a3559b0748d86`; the packaged renderer contains the new parts. **Not run on Windows.**

## 0.21.5 Pipe tool, Eraser in Create & Learn

- `npm test`: all suites pass (710 ok lines). New core test: straight pipe, smooth 90° elbow and
  5-piece mitred elbow with straight ends match the volumes worked out by hand (ring area × centre
  line length; mitred centre line = 2·(N−1)·R·tan(δ/2)) to 0.01 %, the elbow is one part, lying
  flat sits on the bed, and bad inputs (inner ≥ outer, bend radius too small, too few segments)
  give a message.
- Browser (Chromium, real mouse and keyboard), 18 checks pass: Pipe button in both modes, dialog
  fields, default Ø206 / Ø203 5-piece elbow built, edit → smooth + lying flat, inner ≥ outer
  explained, Straight shows Length only and adds a new part; Eraser, Delete, Box, Cylinder, Sphere
  visible in Create & Learn; Eraser button and E key start the eraser there.
- Packaged `app.asar` (Electron, xvfb): the default pipe builds (same volume) and the Eraser shows.
- `LinesCAD-0.21.5-portable.exe`: 115797310 bytes, SHA-256 `bfbc3e73c1f2e78a8bc1e8e516d3d007e22d793933fef50d69ed0ca6acf10ce7`. **Not run on Windows.**

## 0.21.4 copy / paste and rotate axes

- `npm test`: all suites pass (709 ok lines); `methods.test.mjs` adds copy / paste (clipboard,
  bottom-centre anchor, typed offset, part found again after indices change, deleted part) and
  rotate (typed angle about X / Y / Auto through the part centre, axis change after the centre click).
- Browser (Chromium, real mouse and keyboard), 13 checks pass: Ctrl+C with nothing selected
  explains; double-click → Ctrl+C → Ctrl+V → the copy follows the cursor → click places it;
  Ctrl+A → Ctrl+C → Ctrl+V → typed 0,0,100 copies both parts; Ctrl+A → Delete removes all;
  Rotate shows Auto / X / Y / Z; X + typed 90 turns a 40 × 40 × 20 box to 40 × 20 × 40; clicked
  rotation with ← (Y) pressed after the centre click turns about Y; Move shows the axis buttons.
  Earlier: Ctrl+A + Delete / Backspace also pass in Create & Learn mode and after clicking the history.
- CAD lessons by their hint routes: 10 of 11 routes pass; the 11th is the known "fillet every
  edge by double-click, then chamfer" route (geometry kernel limit, covered by the hints since 0.21.2).
- Packaged `app.asar` (Electron, xvfb): copy + paste with a typed offset and rotate about X work.
- `LinesCAD-0.21.4-portable.exe`: 115797752 bytes, SHA-256 `3de1928dc1cf36b902a28c714dc51996e833153136caf811026d19f9acfed1ef`. **Not run on Windows.**

## 0.21.3 3D cabinet building

- `npm test`: all suites pass, including the new `panelmount.test.mjs` (all 19 mission panels and
  the example panel have every DIN device on a rail; slots, overlap, overhang, full rail, riders).
- Browser (Chromium, Playwright, real mouse and keyboard), 25 checks, all pass: empty 3D view →
  Build → MCB refused before a cabinet → cabinet fitted (4 rails, 7 ducts) → MCB on a rail (green
  ghost, rails lit) → MCB between rails refused (red ghost) → second MCB slides in beside the first
  → rail filled to 24 × 18 mm with no overlaps, then "rail is full" → contactor on rail 2 →
  busbar over a rail refused, on clear plate fitted → push button refused with the door open,
  fitted with it closed → drag along a rail, off a rail (put back), onto the other rail → Delete →
  Operate mode. 2D: MCB off a rail refused, near a rail clipped on, Ctrl+D onto the rail, arrow
  off the rail refused, dragging a rail carries its devices.
- All 19 Panel Academy missions still pass through the UI.
- Packaged `app.asar` (Electron, xvfb): Build mode fits a 600 × 800 cabinet (4 rails) and an MCB on a
  rail; an MCB between rails is refused. No page errors.
- `LinesCAD-0.21.3-portable.exe`: 115794857 bytes, SHA-256 `6df78fffb3584d9eee9632ccab38e774a7a1965d463fd19dd9da3a54b91094db`. **Not run on Windows.**

## 0.21.2 mission audit

- `npm test`: all 16 suites passed (664 `ok` checks), including the new `methods` suite.
- Homelab lessons, fixes and installer jobs: every step by typed terminal commands (Node, real
  LabShell) and by the UI in Chromium (Playwright, real mouse / keyboard): cable drag, properties
  panel, Auto IP, workload panel and buttons, router services and router web page, Proxmox page,
  Rack & power, Device Finder (activate, suggest, modify, open in browser, camera sign-in),
  Net Scan, PacketScope, camera and NVR pages, house plan tray / mounting / cable lengths, link
  delete, ribbon Check / Trace, the 3D view's seated desktop browser. 42 UI routes pass (21 lesson / fix, 20 job, 1 in 3D); two
  deliberately partial routes check single steps.
- Panel Academy: all 19 missions completed in the browser with the wire tool (clicking
  terminals), wire Delete, properties fields, levers and push buttons, the test instruments,
  scenario buttons and ribbon Check. (*volt-drop* passes on its own; in one batch run the harness
  guessed a breaker's state wrongly.)
- 3D design lessons: all 11 completed in the browser with the real kernel: R + P drag, typed
  60,40 and 20, Hole tool, circle + Push/Pull through, Fillet / Chamfer on clicked edges and on a
  double-clicked part, Shell, draw on a face + Push/Pull, Tape guide + Dimension, Pattern,
  Mirror, Parameters + an extrude distance using the parameter, text sketch cut, Lay flat,
  Export 3MF (download). Filleting every edge and then chamfering cannot work (kernel limit);
  the hint now says which order to use.
- Packaged `app.asar` (Electron, xvfb): starts with the navigation rail; the *Exact sizes* lesson
  completes by typing 60,40 and 20 (48 000 mm³); an installer job starts. No page or console errors.
- `LinesCAD-0.21.2-portable.exe`: 115790541 bytes, SHA-256 `eff66bc53df6950382f62800c4a9a5da69c0b7776fde570c60545e8b17fe8c69`. **Not run on Windows.**
- Not re-run: the budget challenges through the 3D rack (checked by model and typed routes only).


## 0.21.1 import fix

- `npm test`: all 15 suites passed again (644 `ok` checks).
- Browser (Create & Learn mode): the ribbon Import button is visible; importing a 20 × 20 × 10 mm
  3MF through it gives 4000 mm³ with the right bounds; dropping the same 3MF on the Home page
  switches to the Design Studio and opens the import dialog. No page errors.
- Packaged `app.asar` (Electron, xvfb): Home → *Import a 3D file* → the 3MF imports (4000 mm³).
  No page or console errors.
- `LinesCAD-0.21.1-portable.exe`: 115 788 647 bytes, SHA-256 `f0cae2e8bf6dd9cde86d6587c7e8a4e1f1f4de059b7cb9351e45743ba8b066c2`. **Not run on Windows.**

The 0.21.0 results below still apply to everything else.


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
