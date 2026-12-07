# Known limitations (0.21.0)

**Simulations and figures**
- Simulations are teaching models, not engineering tools. This covers homelab, network,
  circuits, power panels, thermal, noise and Wi-Fi.
- Results are typical values. Nothing here certifies a design or qualifies anyone to work on live
  electrical equipment.
- Calculators give guidance. Check them against the regulations, standards and manufacturer
  data that apply to your job.

**Product data**
- Built-in products are generic, with estimated UK prices and power figures.
- Many panel parts and circuit components have no price, and are counted as unpriced rather
  than guessed.
- No live supplier feeds are connected. Real product data comes only from catalogues you import
  or products you enter.

**AI assistant**
- It needs your own Anthropic API key, an internet connection and the desktop app.
- It can only make these changes:
  - parameters
  - rectangles and circles on the XY / XZ / YZ planes
  - extrudes (join, cut, new)
  - rounding or bevelling every edge
  - hollowing with the top open
  - changing sizes by feature name
  - deleting features
- It cannot pick individual edges or faces, or work in the network, circuit or panel tools.
- Proposals can be wrong. They are checked by the kernel, but always review the size before
  printing.
- On Linux (development only), keys are not stored if the desktop has no keyring.

**Community**
- There is no online community service. Sharing works offline through project files and
  product packs (JSON).

**Platform**
- The Windows EXE is not code-signed, so SmartScreen warns on first run (see SIGNING.md).
- The release EXE is built on Linux. It is tested there by running the packaged `app.asar` in
  Electron under a virtual display.
- The Windows EXE itself is not run on Windows as part of this build. It is checked for size
  and hash only.

**Layout**
- Only the Design Studio side panels can be resized. The Engineering Lab property panels have a
  fixed width.

**Light mode**
- In Create & Learn, advanced ribbon buttons are hidden, not removed. Professional shows
  everything.

**Progress**
- Learning progress and the product library are stored per computer (local storage). They are
  not inside project files.
