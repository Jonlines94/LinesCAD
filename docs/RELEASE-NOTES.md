# Release notes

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
