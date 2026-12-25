# LinesCAD user guide

## Getting started

1. Run `LinesCAD-<version>-portable.exe`. Nothing is installed; settings and autosave live in your
   Windows user profile.
2. **Home** opens first. Pick *New 3D design*, *New network or homelab*, *New electrical panel*,
   *Open…*, or *Continue* your last project. If LinesCAD closed unexpectedly, Home offers to
   recover the autosaved work.
3. Choose your experience on Home: **Create & Learn** (guided, simpler ribbon) or **Professional**.

Keyboard: Ctrl+1 … Ctrl+8 switch sections, Ctrl+K opens the command palette, `?` lists every
shortcut, Ctrl+Z / Ctrl+Y undo / redo, Ctrl+S saves. Drag the edge of the left or right side
panel to resize it (double-click the edge to reset).

## Design Studio (3D CAD)

- Draw on the ground or on any flat face with Line (L), Rectangle (R), Circle (C); Push/Pull (P)
  turns areas into solids. Points snap to corners, centres, circle edges and lines; the grid step
  gets finer as you zoom in (down to 0.01 mm), Alt draws freely. Or use Sketch → Extrude / Revolve / Sweep / Loft.
- Modify with Fillet, Chamfer, Shell, Hole (clearance, counterbore, countersink, heat-set insert,
  tapped), Thread (runs out through open ends; picking a size such as M4 makes the hole or
  shaft that size first), Pattern, Mirror, Split, Move / Rotate / Scale (Rotate: Auto / X / Y / Z
  buttons or arrow keys pick the axis; with a part selected, type an angle and press Enter).
- Select parts with a double-click, a box or Ctrl+A; Delete removes them; Ctrl+C / Ctrl+V copies
- Moving a part onto another (Move / Rotate / Scale) joins them into one solid as soon as they touch or overlap — a cylinder stood on a block becomes one part. Press "Keep separate" on the message (or untick "Join to parts it touches" in the Move step's dialog) to leave it as its own part. Anything you draw and pull joins every part it touches. Parts that share a face but are still separate (older files) get a "Join them" message, or pick them in Components and press Join.
  and pastes (the copy follows the cursor — click to place it, or type x,y,z).
- **Pipe** (Create → Pipe): straight pipe or elbow from outer and inner Ø; an elbow can be smooth
  or made of mitred segments like a sheet-metal duct elbow, with straight ends if wanted.
- Type sizes: every number box accepts maths and parameters (`width / 2 + 3`, `1in`).
- Inspect with Tape (T), Dimension (D), Section; check Overhangs; Lay flat on the bed. The Tape snaps to the part, the grid and lines or circles you've drawn; start it on a drawn line or an edge and move away to place a parallel guide.
- Cone (Create → Cone): bottom Ø, top Ø (0 = point), height. Cones and cylinders can have a bolt hole and a hex nut / bolt-head pocket down the middle (in their dialog); the Hole tool's "Hex nut / bolt head pocket" type puts the same nut trap on any flat face. "Backing recess" (depth, Ø; Ø 0 = automatic) cuts a round step at the mouth of the pocket so a disc can be glued in over the nut or bolt head; it and the pocket depth are both measured from the surface, so the recess never moves the pocket. Or draw it yourself: Circle snaps to the centre of a pocket opening ("centre") and draws on the face around it; then Push/Pull the ring down.
- If Push/Pull finds no area in a drawing, look for red dots: they are line ends that don't meet another line. Close the gap and the area fills. Gaps of a hair (up to about 0.2 % of the drawing's size) close by themselves.
- Export STL, 3MF or STEP, send to your slicer, or render a photo-real image.
- **Lessons** (ribbon → Help → Lessons): 11 guided lessons, each step checked on your real model.
- **Assistant** (ribbon → Help → Assistant): describe a change ("make it 10 mm taller", "hollow it
  with 2 mm walls"); Claude proposes steps, LinesCAD checks them with the geometry kernel and
  shows the list, and nothing changes until you press **Apply**. **Undo** reverts it. Needs your
  own Anthropic API key (see OPTIONAL-SERVICES.md).

- **Countersink** (Modify): click a hole's rim, its inside, or a flat face (all its holes); Auto
  picks the screw size from each hole, or choose M3–M10 or a custom head Ø and angle. Works on
  tilted faces and on holes at an angle to their face (Angled holes: head below the surface or at
  the hole centre). To sink a screw head deeper, use Push/Pull on the countersink (drag in, or
  click and type the recess), or set Recess in the dialog for every hole in that step.

## Engineering Lab and Build & Plan

- **Network & homelab**: place devices from the library, cable them, auto-address, trace paths,
  run servers, VMs and containers, open simulated web UIs and terminals, sit at a desktop PC in
  the 3D rack, plan rooms and Wi-Fi coverage, manage cables. Internet lines can be fibre, a
  LEO satellite dish (Starlink-type) or a 4G/5G backup: set each line Main or Backup, mark one
  Down to test failover on a dual-WAN router, and read the "Future-proof" items in Check
  (backup line, CGNAT and remote access, Cat6a, multi-gig, UPS). Figures are typical estimates.
- **Circuits**: breadboard-style or schematic; live simulation of LEDs, transistors (NPN / PNP,
  N- and P-channel MOSFETs), 555 timers, op-amps, voltage regulators, bridge rectifiers, relays,
  motors, fuses that blow (click a blown fuse to replace it), light sensors and thermistors you set
  the light / temperature of, a signal generator, and on/off and changeover switches you click while
  the simulation runs; with datasheet-limit warnings.
- **Power & control panels**: supplies up to 1000 V (mains, generators, solar PV with inverters
  and batteries), protection (MCB, RCD, RCBO, MCCB, fuses, motor breakers, overload relays),
  control (contactors, relays, timers, push buttons, E-stops), loads and meters. Live simulation
  with trips, fault finding and a test-instrument mode; 3D cabinet view with a working door and
  clickable devices, and a Build mode to fit parts in 3D (DIN devices only clip onto DIN rails,
  in 2D and 3D); **Missions** for 19 guided tasks (~2 h).
- **Calculators** (23): tiles, paint, flooring, plasterboard, stud walls, concrete, cutting list,
  budget, beam deflection, bolt torque, bearing life, ISO 286 fits, motor gearing, thermal
  expansion, cable size, voltage drop, Ohm's law, LED resistor, subnets, VLAN plans, PoE budget,
  rack heat, UPS runtime. Each shows its method; results can be copied. Figures are guidance —
  check against the regulations and product data that apply to your job.

## Product Library

- Search, filter by category / source / rack-mount / price, sort, star (saved), compare up to 4.
- Labels: **Verified** (datasheet link + date checked), **Supplier** (imported catalogue),
  **User** (entered by you), **Estimate** (built-in generic part with typical figures).
- *Place in design* drops a network device or panel part into the right tool.
- *+ Add a product* for your own items; *Import catalogue or shared pack…* reads CSV or JSON
  (`name, maker, model, category, price, power, rackU, …`); *Share my products…* saves yours as a
  file others can import.

## My Projects

- Project details (title, client, site, tags, notes) are saved in the project file.
- **Parts list (whole project)**: network devices, panel parts and circuit components matched to
  the library, with quantities, priced total, items without a price, typical power and rack
  space. Export CSV.
- **Versions**: named snapshots inside the file. **Backups**: the previous file is kept before
  each save (last 10 per project); open one and *Save as* to restore.
- Opening a file from an older LinesCAD upgrades it and keeps the original as
  `… (format 1 backup).lcad`.

## Academy

Tiers: Explorer (0 XP), Apprentice (400), Builder (1500), Specialist (3500), Professional (7000).
Tracks: 3D design & printing, Homelab Academy, network installer jobs, Panel Academy. *Show me
how* reveals the steps (costs a little XP). Progress stays on this computer.

- Importing STL / 3MF: each separate body in the mesh becomes its own part (Components); a shell inside another becomes a hollow; small holes in the mesh are patched. The import dialog says what was done.
