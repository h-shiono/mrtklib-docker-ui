# MRTKLIB Web UI — Project Constitution

## Project Overview

Web UI for [MRTKLIB](https://github.com/h-shiono/MRTKLIB) CLI tools,
running in a Docker container. Users access GNSS post-processing,
real-time positioning, stream relay (incl. CLAS to RTCM3), RINEX
conversion, and data tools from a browser without compiling anything.

- **MRTKLIB version:** 0.7.21 (pinned in `.mrtklib-version`)
- **Unified binary:** `mrtk` with subcommands (`post`, `run`, `relay`,
  `convert`, `ssr2obs`, `ssr2osr`, `bias`, `dump`, `cssr2rtcm3`,
  `l6extract`)
- **UI version:** v0.5.3

## Tech Stack

### Backend
- Python 3.11+, FastAPI, Pydantic v2
- `asyncio.subprocess` for spawning `mrtk` processes
- WebSocket for real-time log/status streaming
- `tomllib` (stdlib) for TOML parsing; TOML is written by hand
  (`generate_conf_file`, `services/toml_extras.py`)
- `uv` for dependency management (src layout)

### Frontend
- React 19 + TypeScript (strict mode), Vite
- **Mantine v8** — UI library (no v6 patterns, no `sx` prop)
- Charts: uPlot (PP Result Viewer time series, obs QC SNR),
  Recharts (RT position scatter / time series), Chart.js (RT sky plot /
  SNR bars); Leaflet + react-leaflet for maps
- IBM Plex Sans + IBM Plex Mono (Google Fonts)
- No external state manager — React `useState` / `useRef`

### Deployment
- Multi-stage Docker build (CMake → Node → uv → runtime)
- Two volumes: `/workspace` (rw), `/data` (ro)
- Single container, same-origin (port 8080, published on `127.0.0.1`
  unless `MRTK_BIND` says otherwise)
- Optional access token `MRTK_AUTH_TOKEN` (`auth.py`); see
  `docs/deployment/security.md` for the threat model

## Directory Structure
```
mrtklib-docker-ui/
├── CLAUDE.md
├── tasks/
│   ├── todo.md        # Active tasks (read before starting work)
│   └── lessons.md     # Accumulated patterns (read before coding)
├── src/mrtklib_web_ui/
│   ├── main.py        # FastAPI entry point
│   ├── auth.py        # Optional access token (middleware + /api/auth)
│   ├── paths.py       # ALLOWED_ROOTS / path checks
│   ├── api/           # Routers: mrtk_post, mrtk_run, mrtk_relay,
│   │                  #   clas_pipeline, convert, downloader, presets,
│   │                  #   files, config, ai, obs_qc
│   └── services/      # Business logic per feature
├── tests/             # pytest (backend); fixtures/ shared with Vitest
├── frontend/src/
│   ├── App.tsx        # Shell, header mode switch, PP panel
│   ├── components/
│   │   ├── common/    # OptionLabel, MaskedPathInput
│   │   ├── tools/     # Time Converter, AI Settings; downloader/ (sources,
│   │   │              #   results, credentials)
│   │   ├── viewer/    # PP Result Viewer (Chart, 2D plot, Map)
│   │   ├── obsViewer/ # Observation QC charts
│   │   └── ...        # Feature components (flat)
│   ├── config/        # optionMeta.ts, sectionSearchIndex.ts
│   ├── hooks/         # useFollowScroll, useWebSocket, ...
│   ├── types/         # MrtkPostConfig etc.
│   ├── theme.ts       # Mantine theme + cssVariablesResolver
│   └── utils/         # gnssTime, configToBackend, tomlImport, ...
├── docs/              # Documentation site source (Zensical, reads
│                      #   mkdocs.yml; published from main by docs.yml)
├── mkdocs.yml
├── CONTRIBUTING.md    # Dev setup, architecture, releases and images
├── docker/Dockerfile
├── docker-compose.yml
└── .env.example
```

## Architecture Rules

### Navigation
The header has a mode switch for the two primary modes,
**Real-time | Post-processing**, and separate header buttons for
**Streams** (Multi-Stream, CLAS to RTCM3; per stream Messages / Receiver /
Console / Log) | **Monitor** |
**Tools** (Conversion: RINEX Converter, Hatanaka; Time Converter; Download:
CORS Stations, IGS Products, QZSS L6, Credentials; AI Settings). One-shot file tools (ssr2obs, dump, l6extract, ...)
belong in Tools too.

Real-time and Post-processing use `ConsoleFrame`: a collapsible
Config column (left) and a Workspace column (right: Chart / Solution /
Console / Trace sub-tabs). The config panels use a section rail + form
layout like VS Code Settings. Tools uses `ToolsSidebar` + panel; the
Conversion panel stays mounted while another tool is open, so a running
conversion keeps its log. The Downloader panel stays mounted too: its forms
keep what was entered. Its requests only start a job
(`services/download_jobs.py`); progress is state, not a log, so it is polled
from `GET /api/downloader/status` instead of a WebSocket.

### Form layout convention
All config panels use **label-left / input-right** through the shared
`FormRow` (130px label, 30px field), inside a `<Stack gap={6}>`. Inputs take
their size from the theme, so do not set `size`. See `DESIGN.md`.
```tsx
<FormRow label="Label" trailing={<ActionIcon size={30} ... />}>
  <Select ... />
</FormRow>
```

### Section headers
Use the shared `SectionHeader` component with a `?` icon that
opens the MRTKLIB reference docs at the correct anchor:
```tsx
<SectionHeader title="Basic Strategy" anchor="basic-strategy" />
```

SECTION_ANCHORS map lives in `frontend/src/components/ProcessingConfigTabs.tsx`.

### TOML I/O — lossless round-trip
`tomlToConfig` records which keys it reads; the keys it does not read go to
`config.extraToml` (always set, so a new import replaces the old extras).
`configToBackend` sends them as `extra_toml`, and `generate_conf_file` merges
them under the generated TOML (`services/toml_extras.py`): generated keys
win, and with no extras the output is unchanged. So unknown/future keys
survive import → export, presets, and the TOML passed to `mrtk`.
A key the form reads is owned by the form and never comes from `extraToml`,
even in a mode that does not write it. `[streams]` is never kept, and RT
drops `[console] passwd`. The TOML Preview lists the kept keys
(`tomlExtrasPreview.ts`), credentials masked. Loading a TOML (import,
preset, Assistant) keeps the settings a TOML does not carry: the PP time
range and the trace level (`keepNotInToml`).

### Preset storage
Presets saved to `/workspace/presets/{mode}/` as `.toml` files: the
generated MRTKLIB TOML (`export-conf` output). Presets saved before #230
hold the camelCase form state; `tomlToConfig` reads both.
Backend endpoints: `GET/POST/PUT/DELETE /api/presets/{mode}/{id}`.
PP and RT presets are namespaced independently.

### Credential priority (Data Downloader)
1. `~/.netrc` mount — `/home/mrtk/.netrc` in the container (highest)
2. `EARTHDATA_USER` / `GSI_FTP_USER` env vars (`GSI_USER` still works)
3. `/workspace/.credentials.toml` stored via UI

### Access token
`auth.AuthMiddleware` (pure ASGI, so it sees WebSocket handshakes) refuses
every route without the session cookie or `Authorization: Bearer` when
`MRTK_AUTH_TOKEN` is set. The page authenticates by cookie only: `fetch`,
download links and `new WebSocket` need no change, and must not put the
token in a header or URL. `AuthGate` (in `main.tsx`) mounts `App` only once
the browser may use the API. A new public route goes in `auth.is_public`
and in `tests/test_auth.py`; everything else is covered by default.

### Path security
All file API endpoints enforce:
```python
ALLOWED_ROOTS = [
    Path("/workspace"),              # read-write
    Path("/data"),                   # read-only
    Path("/opt/mrtklib/corrections"),# read-only (bundled system files)
]
```
Reject any path outside these roots with 403.
Writes are restricted to `/workspace` only.

### Color semantics (quality badges / scatter)
```typescript
const QUALITY_COLOR = {
  1: '#22c55e',  // Fix
  2: '#f59e0b',  // Float
  3: '#a855f7',  // SBAS
  4: '#6b7280',  // DGPS
  5: '#ef4444',  // Single
  6: '#3b82f6',  // PPP
  7: '#06b6d4',  // DR
};
```
Single source: `frontend/src/utils/quality.ts` (`qualityColor` / `qualityLabel`).

### Constellation colors (Sky Plot / SNR)
```typescript
const SYS_COLOR = {
  GPS:     '#3b82f6',
  GLONASS: '#a855f7',
  Galileo: '#f59e0b',
  QZSS:    '#22c55e',
  BeiDou:  '#ef4444',
  SBAS:    '#6b7280',
};
```

## Development Commands

### Backend
```bash
uv sync
uv run uvicorn mrtklib_web_ui.main:app --reload --host 0.0.0.0 --port 8000
uv run pytest      # backend tests (tests/)
```

### Frontend
```bash
cd frontend
npm install
npm run dev        # http://localhost:5173 (proxies to :8000)
npm run build
npm test           # Vitest + Testing Library (src/**/*.test.ts(x))
npm run lint
```

### Docker
```bash
docker compose up --build
# Access: http://localhost:8080
scripts/docker_smoke_test.sh IMAGE   # what CI runs on the built image
```

## Key Constraints for Claude Code

1. **Mantine v8 only.** Never use v6 patterns or the `sx` prop.
   Use `style` prop for inline overrides.

2. **Never change form field logic or validation** unless explicitly
   asked. UI restructuring tasks touch navigation/layout only.

3. **WebSocket pattern:** All streaming follows the existing
   post/run WebSocket implementation. New features (convert, tools)
   must replicate this pattern exactly. Exception: the Downloader polls
   its progress (see Navigation).

4. **`minWidth: 0` in flex containers.** Always add this to flex
   children that should not overflow. Omitting it is the #1 cause
   of layout bugs in this project.

5. **IBM Plex Mono for all numeric/code output.** Coordinates,
   console text, TOML preview, RINEX preview, command preview.

6. **Read `tasks/lessons.md` before writing any code.**
   It contains patterns that prevent recurring mistakes.

7. **Read `tasks/todo.md` before starting any task.**
   Check for in-progress items or dependencies.

8. **Reviewing a PR:** read `.greptile/rules.md` as well. It holds
   the threat model, MRTKLIB / library behaviour and severity rules that
   Greptile reviews with.
