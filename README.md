# LinesCAD

A Windows desktop app for designing, planning, simulating and learning: parametric 3D CAD for
3D printing, network / homelab design with a 3D rack, electronic circuits, electrical switchboards
and control panels, calculators, a product library, and an academy of guided missions.

© Lines Dev Ltd. Delivered as a single portable Windows EXE (no installer, no local web server).

**Download:** [`download/`](download/) — the newest `LinesCAD-<version>-portable.exe`. The EXE is
not code-signed yet, so Windows SmartScreen asks once (*More info → Run anyway*). See
[SIGNING.md](SIGNING.md).

> Simulations (homelab, circuits, power panels, thermal) behave like the real thing in the ways
> each tool and mission teaches, but they are simulations: figures are typical estimates, nothing
> here is engineering certification or a qualification to work on live equipment.

## Two experiences

- **Create & Learn** (default for new users): guided, fewer advanced buttons, method details open
  in calculators.
- **Professional**: the full toolset. Switch on Home or in Settings.

## Sections (left rail, Ctrl+1 … Ctrl+8)

| Section | What it does |
|---|---|
| Home | Continue your project, start something new, crash recovery, your learning progress and recommended next lesson, recent products |
| Design Studio | Parametric CAD (sketch → extrude, Push/Pull, holes, fillets, shells, threads, patterns, joints, render, export STL / 3MF / STEP), 3D design lessons, AI design assistant |
| Build & Plan | House / room plan, 3D server rack, rack power and costs, DIY & construction calculators |
| Engineering Lab | Network designer + homelab simulator, circuit simulator, power & control panel designer (up to 1000 V, generators, solar), engineering calculators |
| Academy | Five tiers (Explorer → Professional), XP and achievements across 3D design lessons, Homelab Academy, installer jobs and Panel Academy |
| Product Library | 365 built-in generic parts (labelled *Estimate*), supplier catalogue import, your own products, search / filter / compare / save, place into a design |
| My Projects | Project details, whole-project parts list (CSV), versions, backups, recent files, examples |
| Settings | Experience, theme, AI assistant key, shortcuts, updates |

## Documentation

- [User guide](docs/USER-GUIDE.md)
- [Building from source and dependencies](docs/BUILDING.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Optional services setup (AI assistant, update feed)](docs/OPTIONAL-SERVICES.md)
- [Release notes](docs/RELEASE-NOTES.md)
- [Test results](docs/TEST-RESULTS.md)
- [Known limitations](docs/KNOWN-LIMITATIONS.md)
- [Code signing](SIGNING.md)
