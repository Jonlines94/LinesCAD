# Release notes

## 0.21.21 — STL / 3MF imports that hold several bodies, hollows or gaps

- An STL with two separate closed bodies in it (e.g. two plates exported together) was refused as
  "not closed (watertight)", although the mesh was perfectly closed. Each separate body in a mesh
  now comes in as its own part (Components panel), so you can edit, move, join or delete them.
- A closed shell inside another (a hollow) is cut out of the outer body instead of failing.
- Small holes in an open mesh are patched (each open loop is filled), and pieces that still can't
  become solid are left out instead of failing the whole import.
- Vertices that are a hair apart are welded first, and the import dialog says what it did
  ("Imported: 2 parts · 1 gap in the mesh patched").

## 0.21.20 — drawn shapes join every part they touch

- A shape drawn and pulled (Push/Pull, pulled sketch areas) was added only to the one part it
  overlapped most. In a model where a cylinder was its own part (made separately, or saved before
  0.21.19), a new shape touching both the cylinder and the block joined just one of them. New
  material now joins every part it shares a face with, so everything it touches becomes one solid.
- When parts share a face but are still separate (older files, a part created on its own), a message
  offers **Join them** — once per change, not after Explode, Keep separate, a New component you just
  made, or in an assembly with joints.

## 0.21.19 — moved parts join what they touch

- A part made on its own (e.g. a cylinder created away from a block) and then moved onto another
  part with Move, Rotate or Scale used to stay a separate component, so the two did not build as
  one solid. Now the moved part is joined to any part it touches or overlaps, like a Join.
- A message says it was joined, with a **Keep separate** button; the Move step's dialog has the same
  choice ("Join to parts it touches"). Copies (Ctrl while moving, Ctrl+V) are never joined.
- Moving onto a face: the cursor no longer snaps to centres and midpoints hidden behind the part
  (a rounded block's bottom corner centres could pull the point down to the floor).
- Models saved before this version are unchanged: select the parts in Components and press Join, or
  do the move again.

## 0.21.18 — ten new circuit parts

Electronics → Circuit has ten new parts, all simulated live, with a schematic symbol, a realistic
look, settings and readings in the properties panel, datasheet-style warnings and SPICE export:

- **PNP transistor** (2N3906, BC557, TIP125 Darlington): high-side switching; warns on collector
  current, dissipation and "only partly on".
- **P-channel MOSFET** (BS250, IRLML6402, IRF9540N): pull the gate below the source to switch a load
  on the positive side; body diode included; warns about a floating gate (add a pull-up).
- **Bridge rectifier** (DB107, W04): pins ~ ~ + −. Feed it from the signal generator and add a
  reservoir capacitor to see AC turned into DC (peak minus two diode drops). Warns on reverse
  voltage, surge current and average current.
- **Voltage regulator** (LM7805 / 7809 / 7812 and an LM1117-3.3 low-dropout): IN, GND, OUT. It
  regulates, drops out when the input is too low (and says how much it needs), current-limits on
  an overload, draws its quiescent current, and warns when it turns too much power into heat.
- **Op-amp** (LM358, TL072): − + inputs, output, V+ and V−. It behaves as a linear amplifier whose
  output stops at its supply rails, so gain stages and comparators (e.g. a light switch with the
  LDR) work as expected. Readings show IN+, IN−, output and whether it is saturated.
- **Light sensor (LDR)**: pick the light level (dark → sunshine); resistance falls as the light rises.
- **Thermistor (NTC)**: 10 kΩ, B3950 by default; set the temperature and watch the resistance change.
- **Fuse** (100 mA – 10 A quick-blow): carries its rating; an overload heats it and blows it after a
  realistic delay (a 5× overload takes a few milliseconds). A blown fuse stays open: find the fault,
  then click the fuse (or "Replace fuse") to put a new one in.
- **Signal generator**: sine, square or triangle; frequency 0.01 Hz – 1 kHz, amplitude and DC offset.
  Add a Scope to watch the waveform.
- **Changeover switch (SPDT)**: COM goes to A or B; click it while the simulation runs to flip it.

Figures are typical values for these common parts, not measurements; check the datasheet of the part
you buy.

## 0.21.17 — backing recess no longer pushes the pocket down

- The backing recess and the hex pocket are now both measured **from the surface**. A 9 mm pocket
  with a 3 mm recess is a round seat 3 mm deep and a hex pocket that still goes 9 mm in from the
  face. In 0.21.16 the recess pushed the whole pocket 3 mm deeper. Nothing else moves when you
  change the recess. A recess deeper than the pocket simply takes the pocket's place.

## 0.21.16 — backing recess over a nut / bolt-head pocket, drawing from pocket centres

- **Backing recess**: every hex pocket (Cylinder, Cone, Hexagon, and Hole → Hex nut / bolt head
  pocket) has a "Backing recess" depth and "Recess Ø". It cuts a round step at the mouth of the
  pocket so a disc or plate can be glued in over the nut or bolt head. The hex pocket starts below
  the recess, so it keeps its full depth. Recess Ø 0 = automatic: 2 mm wider than the hexagon's
  corners. Make the disc about 0.3 mm smaller than the recess. Reopen the feature later to add or
  change it. The dialog says if the recess is not wider than the hexagon or does not fit the part.
- **Drawing from the middle of an opening**: Circle, Rectangle and Line now snap to the centre of a
  hex or square pocket (or any hole) in a flat face ("centre"). The drawing goes on the face around
  the pocket, not the pocket floor or the ground. So you can also do it the SketchUp way: draw a
  circle from the pocket centre, then Push/Pull the ring down.

## 0.21.15 — Hexagon tool

- **Hexagon** (Create → Hexagon, or "Hexagon (nut-sized)" in the command palette): a solid hexagon
  for pieces that sit behind a nut and hold it. Pick a nut size (M2–M12) and it is exactly as wide
  across the flats as that nut (ISO 4032), or choose Custom and type the width across the flats.
  "Make wider by" leaves a lip round the nut; Height and Turn (0° = flats front and back, 30° = a
  corner to the front) as you need.
- It starts with the **bolt hole for that nut size** through the middle (Ø6.6 for M6, Ø9 for M8…),
  or any other hole size, or none. A **nut pocket** can go in the bottom or top, lined up with the
  hexagon's flats; the dialog says if it leaves no wall.
- The dialog shows the width across the flats and across the corners.

## 0.21.14 — cones, centre holes and hex nut pockets

- **Cone** (Create → Cone): set the bottom Ø, top Ø (0 = a point; a bigger top makes it upside
  down) and height.
- **Holes and hex pockets down the middle** of a Cone or Cylinder, right in its dialog: a bolt
  clearance hole (M2–M12 or a custom Ø) and a hexagon pocket for a nut or a bolt head (M2–M12 or
  custom across flats), in the bottom or the top. Sizes follow ISO hex nuts / bolt heads, with
  0.3 mm extra across the flats by default so a printed part takes the nut. Depth defaults to the
  nut thickness (or head height) + 0.2 mm. The dialog says if the pocket doesn't fit.
- **Hole tool → "Hex nut / bolt head pocket"**: the same nut trap on any flat face — a clearance
  hole with a hex pocket at the surface.
- Round parts no longer show a black seam line down their side.

## 0.21.13 — drawings with tiny gaps can be pulled

- **Outlines that almost meet now close.** When lines and arcs drawn by hand miss each other by a
  hair (a line ending a fraction of a millimetre short of another), no area formed and Push/Pull
  had nothing to take. Ends within about 0.2 % of the drawing's size (0.05–0.5 mm) are now joined,
  and the shape fills and pulls as normal. The lines you drew are shown as drawn.
- **Push/Pull shows where a bigger gap is**: red dots mark line ends that don't meet another
  line, and if a drawing has no area yet a message says how to close it (draw from one red dot to
  the next, or drag the end onto the line).

## 0.21.12 — the Tape snaps to your drawings

- **The Tape (ruler) now snaps to lines and circles you've drawn**, not just the grid and the
  part: their ends, corners, circle centres and quarter points, and anywhere along a drawn line or
  exactly on a circle's edge. Away from drawings it still snaps to the grid.
- Starting a tape on a drawn line and moving away from it places a guide parallel to that line,
  the same as starting on an edge of the part (on a drawn circle, the guide runs along its
  tangent).

## 0.21.11 — snapping to circles, finer drawing steps

- **Snap to the edge of a circle**: while drawing, the pointer now lands exactly on the edge of a
  circle you've drawn (or a round edge of the part), not just its centre. Circles also offer their
  four quarter points, and rectangles and polygons their corners.
- **0.1 mm steps**: the drawing grid gets finer as you zoom in — 0.5, 0.1, 0.05, down to 0.01 mm —
  so zoom in to place points in 0.1 mm steps. Zoomed out it uses the Snap setting (1 mm by
  default) as before. Hold Alt to draw freely, or type an exact length.
- **Lines no longer jump onto nearby lines**: a point only snaps onto another line when the
  pointer is within 5 px of it (was 8), so you can stop just short of a line. A line only stops the
  chain when you actually click onto another line, not when a grid point happens to lie on one.
- A circle's radius snaps to whole grid steps (10 mm, not 10.51 mm from a grid corner off to the
  side).

## 0.21.10 — threads fill the whole hole

- **Threads now run right out through the open ends** of a hole or a shaft, like a real tap or
  die. Before, the groove stopped just short of each face, which left a plain band and a flat
  groove end showing at the mouth of the hole. A blind hole's floor or a shoulder is still left
  alone: the thread only runs out where the face opens into air.
- **A chosen size sets the diameter.** Picking M4 on a hole drawn bigger than M4 used to be
  refused (or gave a thread with the wrong depth). Now the hole is filled down to the M4 tap
  drill (Ø3.3) and threaded, so you get an M4 thread whatever size the hole was drawn. A shaft
  thicker than the chosen size is turned down to it. "Automatic" works as before, from the
  diameter you drew. The dialog says when it resized the hole or shaft.
- The thread cut is checked against the groove's expected volume and redone a different way if
  the geometry kernel gets it wrong, instead of quietly leaving the part unthreaded.

## 0.21.9 — recess countersinks (Push/Pull or Recess field)

- **Push/Pull a countersink**: with Push/Pull, hover a countersink's cone (it highlights and the
  hint says "Countersink") and drag **in** to sink the screw head deeper, **out** to bring it back
  (it stops at flush). The part updates live while you drag; Esc cancels. Or click it, type the
  recess in mm and press Enter. Only that hole changes; undo brings it back.
- A recessed countersink keeps its cone and adds a head-size pocket above it, so the head sits
  that far below the surface.
- **Recess** field in the Countersink dialog sets the same recess for every hole in that step. A
  hole recessed with Push/Pull keeps its own value, and the dialog says how many holes have one.

## 0.21.8 — countersinks on angled faces

- The **Countersink** tool now works on angled faces:
  - a **tilted face** with the hole square to it (e.g. a hole drilled into a sloped side) gets the
    same countersink as a flat face;
  - a hole that meets its face **at an angle** (e.g. a vertical hole through a sloped top, where the
    rim is an oval) is countersunk along the hole, so the screw goes in straight. The dialog shows
    the angle ("30° to the face").
- **Angled holes** setting: *Below surface* (default) sinks the head just below the face all round,
  with a small head-size recess on the high side so the head can seat; *At hole centre* puts the
  head's top where the hole meets the face (less cutting, but the low side of the head stands
  proud). Square holes are the same either way.
- Holes that run within 15° of the face, and holes meeting curved faces, are not countersunk.

## 0.21.7 — Countersink tool

- **Countersink** (ribbon → Modify → Countersink, or Ctrl+K "Countersink"): countersinks holes you
  already have — made with Push/Pull, an extruded circle, the Hole tool or a revolve — for
  flat-head screws. Click a hole's rim, click inside the hole, or click a flat face to take every
  round hole in it (click again to remove).
- **Screw**: *Auto* picks the largest listed screw that fits each hole (Ø3.4 → M3, Ø4.5 → M4 …),
  or choose M3–M10 countersunk. Head Ø is ISO 10642's theoretical maximum plus an **Extra Ø**
  (default 0.3 mm) so the printed head sits flush. *Custom* takes your own head Ø and angle (90°
  metric, 82° imperial, 100°, 120°) — use it for M2 / M2.5 or other screws, from the screw's data.
- The dialog shows each size used, its head Ø and depth. Pegs and the outside of cylinders are
  left alone (with a note), and it is one step in the history, editable any time.
- Imported STL / 3MF meshes have faceted holes, not round edges, so the tool cannot pick them; use
  the Hole tool's countersink there.

## 0.21.6 — satellite and 4G backup lines, failover, future-proof check

- **New parts** (Library → Internet & backup): *Satellite dish — LEO (Starlink-type)*, a generic
  low-orbit satellite line; *4G / 5G router — backup line*; *XGS-PON ONT (10G fibre)*; *Dual-WAN
  router (Wi-Fi 7, 10G, failover)*; and an *8-port 10G multi-gig switch*. Speeds, latency and power
  (the dish ≈ 50–100 W) are typical estimates — real figures vary with location, plan, sky view and
  signal.
- **Several Internet lines**: each line has a **Line** setting (Main / Backup) and a **Status**
  (Working / Down — simulate an outage). A router with failover moves traffic to the next working
  line; an ordinary router with one WAN port does not, and Check says so. Traces, ping and
  traceroute go through the line in use (satellite hops and its extra latency included).
- **CGNAT**: satellite and mobile lines share a public IPv4 address. Port forwards behind them are
  flagged as unreachable (Check and the router admin page), and the router page shows the shared
  WAN address. Use an outbound VPN such as Tailscale instead.
- **Future-proof suggestions** in Check (information only): a backup line for a single-line site,
  a dual-WAN router, a VPN overlay or IPv6 when every line is CGNAT, Cat6a instead of Cat5e, long
  Cat6 runs for 10G, fast access points on slow ports, switches nearly full, a 1 G router WAN port,
  and a UPS for the router (and the dish).
- **Installer job** "Farmhouse: satellite with a 4G backup" (level 3): cable the dish, swap in a
  dual-WAN router, add the 4G backup, prove the failover, remove the useless port forward and set
  up Tailscale for remote camera viewing.

## 0.21.5 — Pipe tool, Eraser back in Create & Learn

- **Pipe** (ribbon → Create → Pipe, or Ctrl+K "Pipe / elbow"): a straight pipe or an elbow from
  its **outer Ø** and **inner Ø** (the wall thickness is shown; inner 0 = solid bar). Elbows take a
  bend angle (up to 180°), a bend radius to the centre line, optional straight lengths at each end,
  and **Segments**: 0 for a smooth bend, or 2–30 straight pieces with mitred joints like an
  adjustable sheet-metal duct elbow (5 is common for 90°). Standing (starts on the floor going up,
  turns towards +X) or lying flat on the bed. It is one step in the history: edit it any time to
  change the sizes. A new pipe is its own part by default. Example: outer 206, inner 203, 90°,
  radius 206, 5 segments.
- **Eraser, Delete, Box, Cylinder and Sphere** are shown in Create & Learn mode again (they were
  only in Professional mode, so the Eraser looked removed). The E key works in both modes.

## 0.21.4 — copy and paste parts, rotate about X / Y / Z

- **Ctrl+C / Ctrl+V for parts** in the Design Studio. Select parts (double-click, drag a box or
  Ctrl+A), Ctrl+C, then Ctrl+V: the copy follows the cursor by its bottom centre and a click places
  it, or type `x,y,z` for an exact offset. A paste is an ordinary Copy step in the history. The
  copied part is found again by its shape and place, so a paste still works after other parts are
  added or deleted; if the part itself changed or was deleted, it says so. Paste works within the
  same design (not between files).
- **Rotate about any axis.** While rotating (and moving) there are **Auto / X / Y / Z** buttons next
  to the measurements box; the arrow keys (→ X, ← Y, ↑ Z, ↓ Auto) do the same. The axis can now be
  changed after the centre is clicked (before, only the face under the first click decided it, so
  turning a part about X or Y needed a vertical face). With a part selected you can also just type
  an angle and press Enter: it turns about the part's own centre and the chosen axis.
- Ctrl+A then Delete (or Backspace) was checked again: it deletes every part, from the view or
  after clicking in the history.
- Shortcut sheet (?) lists Ctrl+C / Ctrl+V, Delete and the rotate axes.

## 0.21.3 — build cabinets in 3D, DIN devices only on DIN rails

- **3D cabinet: Build mode.** Open Power → 3D cabinet → 🔧 Build. Pick a part in the tree on the
  left and click in the cabinet to fit it. Start with an enclosure (it comes with DIN rails and
  duct); an empty view says how. While you place a DIN device the rails light green and a ghost
  shows where it will go (red = will not fit, with the reason). Plate devices go on clear mounting
  plate (not over a rail or another device); door devices go on the door once it is closed; field
  devices (supplies, loads) stay in the 2D drawing. Drag a device to move it (onto another rail
  too), click to select, Delete removes. 👆 Operate brings back the old click-to-operate view.
- **DIN devices only clip onto DIN rails**, in 2D and 3D: on a rail, wholly within its length, never
  overlapping another device. Placing snaps to the nearest free space on the rail under the
  pointer; off a rail, hanging off the end, on top of another device or on a full rail is refused
  with a message, and a move or arrow-key nudge that leaves a rail is put back. An overload relay
  still plugs in under a contactor, and a comb busbar still sits on breaker tops.
- Ctrl+D copies a DIN device into the next free space on its rail. Dragging a rail carries the
  devices clipped to it; dragging a contactor carries its overload relay.
- 3D outlines: yellow round the selection, red round any DIN device not on a rail (older drawings).
- Fixed panels that broke the rule: the split-load mission's devices sat 30 mm below their rail,
  and the isolator in the motor-starter missions and the example panel hung off the rail end.
- Test `test/panelmount.test.mjs` (every mission panel and the example, slots, full rails, riders).

## 0.21.2 — every mission checked by every method

All Homelab lessons, fixes, challenges and installer jobs, the 19 Panel Academy missions and the
11 3D design lessons were played through again by each route their hints give (terminal,
properties panel, drawing, web pages, installer tools, ribbon, 3D, house plan, wire tool, test
instruments, keyboard and mouse in the Design Studio). Fixed what did not work:

**3D design lessons**
- Typed sizes while drawing: after the first click of a rectangle, type `60,40` and press Enter
  (circle / polygon: radius; line: length along the cursor). Before, Enter threw the drawing
  away, so the *Exact sizes* lesson could not be done the way it says.
- Double-click a part, then Fillet / Chamfer, now does every edge of that part, as the lesson
  says. Before, it made a failing feature ("Select one or more edges").
- The lesson panel no longer hides the part: an empty view starts with the origin to the right
  of the panel, and Fit (including the automatic one) frames the part in the free area.
- Fillet / chamfer hints no longer lead into a dead end (a rounded edge cannot be chamfered).

**Homelab and installer jobs**
- `docker run -p 8080:80 …` publishes the app on the host port you give (it was ignored).
- Device Finder: typing an address in the computer's subnet sets the gateway to match, and
  Modify refuses a gateway outside the new subnet (*Lost camera address* left the old one).
- Workloads (VMs / containers) have Gateway and DNS fields in the panel, as the hints say.
- Fit in the network drawing keeps devices out from under the mission panel; in the house plan
  the mission panel no longer covers the equipment tray (*Doorbell* job).
- Doorbell height hints say 1.3 m (the field is in metres); a value over 20 is read as mm.
- `portfwd del` explains a missing or wrong number; clearer hints for the NAS pool, the
  second Pi-hole and the router swap.

**Panel Academy**
- Fit keeps the panel drawing out from under the mission panel.

## 0.21.1 — import fix

- The Import button (3MF, STL, STEP) was hidden in Create & Learn mode, and the old welcome
  screen's import action went when Home replaced it, so beginners had no way to import. It now
  shows in both modes.
- Home has an **Import a 3D file** card.
- Drag a 3MF, STL or STEP file onto the window to import it, from any section.
- Import from a page or the Engineering Lab switches to the Design Studio first. If a sketch or
  dialog is open, it now says to finish that first instead of doing nothing.

## 0.21.0 — platform update

**New app shell**
- Eight sections on a left rail (Home, Design Studio, Build & Plan, Engineering Lab, Academy,
  Product Library, My Projects, Settings), Ctrl+1 … Ctrl+8.
- Two experiences: Create & Learn and Professional.
- Home dashboard: continue, new project types, crash recovery, learning progress with a
  recommended next lesson, recent projects and products.
- Resizable side panels in the Design Studio (drag the edge; double-click resets).

**Power & control panels** (Engineering Lab → Power)
- Switchboards and control cabinets with supplies up to 1000 V: mains (TN-S, TN-C-S, TT),
  generators, solar PV strings, inverters and batteries.
- Folder-tree library of panel components and a live AC/DC simulation: protection trips,
  control logic, motors, metering and a test-instrument mode.
- Realistic and schematic drawing, plus a 3D cabinet view with a working door and clickable
  devices.
- Panel Academy: 19 missions (about 2.2 h): first light, distribution, RCDs, motor starters
  (DOL, start/stop, overload, E-stop), fault finding, voltage drop, breaking capacity, generators
  with changeover, and solar strings.

**Calculators**
- 23 calculators with written methods: DIY / construction, mechanical, electrical and network.

**Product Library**
- 365 built-in generic parts (labelled Estimate) from the network, panel and circuit catalogues.
- Search, filters, sort, saved items, recent items and compare (up to 4).
- Place a product into a design.
- Your own products, including Verified items (needs an https datasheet and a checked date).
- Supplier catalogue import (CSV / JSON, labelled Supplier).
- Share your products as a file.

**Projects**
- Project details: title, client, site, tags and notes.
- Whole-project parts list with CSV export.
- File format 2, with migration from older files; the original is kept as a backup.
- Rolling backups before every save (last 10 per project).
- Files from a newer version are refused with a clear message.

**Academy**
- Five tiers (Explorer → Professional) with XP and achievements.
- 11 guided 3D design lessons, each checked on your real model.
- Panel Academy track alongside Homelab Academy and the installer jobs.

**AI design assistant** (optional, your own Anthropic API key)
- Describe a change; Claude proposes structured operations.
- LinesCAD validates the operations, checks them with the geometry kernel, and shows them as a list.
- You apply the changes as one undo step.
- The key is encrypted on the computer and never reaches the page.

**Security**
- Links now open only after a confirmation dialog, and only for https URLs. Before, any link
  could open the browser without asking.
- New IPC handlers check where each call comes from.

## Earlier versions

Earlier release notes are kept in `CLAUDE.md` (v0.2 – v0.20.0) and in each `download/latest.json`.
