# TraceX Litar Broad

**TraceX Litar Broad** is a self-hosted, GPU-accelerated PCB boardview and schematic PDF inspection workbench for board-level electronics repair — featuring a modern JCID Drawing-inspired dark-precision interface and full **Bahasa Melayu** & **English** UI support.

Built on top of the open-source [BoardRipper](https://github.com/AlexeyInwerp/BoardRipper) engine (**GNU AGPL-3.0**).

## Highlights

- **14 PCB boardview formats**: BVR1/BVR3, BRD (Apple / Allegro v15–v18 / EAGLE), BDV, BDV ASC, FZ, GenCAD, Mentor Neutral, XZZ, TVW, Altium PcbDoc, and KiCad.
- **Side-by-side schematic PDF viewer**: Synchronized board ↔ PDF lookup, full-text search index, watermark filtering, and two-window mode.
- **Modern dark-precision UI (TraceX Precision)**: Slate-navy engineering surfaces (`#0a0f18` / `#101826` / `#0d1522`), technical cyan-teal accents (`#14b8d4`), `Inter` + `JetBrains Mono` tabular typography, sleek top command search, left activity rail, crisp Dockview tabs, and live telemetry status bar pills.
- **Multi-language UI**: Full **Bahasa Melayu (`ms`)** and **English (`en`)** support alongside Deutsch, 简体中文, Русский, and Español. Switch languages directly on the start page or via `?lang=ms`.
- **Self-hosted via Docker**: Ships with a Go backend, SQLite library scanner, PDF text indexer, and bundled board reference database.

## Quick start

### Docker (recommended)

```bash
docker compose up -d
# → http://localhost:8081
```

Place your board files and schematic PDFs in `./library` (or mount your own read-only volumes under `/library/<Group>:ro` in `docker-compose.yml`). Persistent uploads, indexes, and worklists live in `./data`.

### Build from source

```bash
# Build the frontend bundle:
cd src/frontend && npm install && npm run build && cd ../..

# Run the Go server (requires Go 1.25):
cd src/backend
STATIC_DIR=../frontend/dist DATA_DIR=../../data LIBRARY_DIR=/path/to/boards go run .
# → http://localhost:8080
```

### Frontend development

```bash
cd src/frontend
npm install
npm run dev       # http://localhost:8082
```

### Checks & tests

```bash
cd src/frontend
npm run i18n:check   # verifies code ↔ en.json ↔ all catalogs (including ms)
npm run test:unit    # unit tests including theme contrast gates & i18n catalogs
npm run build        # TypeScript check + production Vite bundle
```

## License & Attribution

TraceX Litar Broad is released under the **GNU Affero General Public License v3.0** (`AGPL-3.0`). See [LICENSE](LICENSE) for the full text.

This project is a rebranded and UI-redesigned derivative of **[BoardRipper](https://github.com/AlexeyInwerp/BoardRipper)** by Alexey Lavrov (`AGPL-3.0`), and incorporates open-source boardview parsers and libraries credited in [THIRD_PARTY.md](THIRD_PARTY.md) (including KiCad, OpenBoardView, PixiJS, React, Dockview, PDF.js, and Tabler Icons).
