# System architecture

Graceland is a single-process-tree Electron app. No server, no account, no network needed.

```
Operator window (React)  --invoke-->  Main process  --frames-->  Audience window (React)
  src/renderer/operator   <--events--  src/main                    src/renderer/output
        \______________ src/renderer/render (one slide renderer) ______________/
                         src/shared (model, IPC contract, pure logic)
```

| Rule | Why |
|---|---|
| The main process owns the live state; windows hold copies | An operator-window crash or reload cannot change what the congregation sees |
| Going live takes a **snapshot** (`Playlist`) | Editing a song mid-service never changes the audience until "Update live" |
| `src/shared/model.ts` (zod) is the only schema definition | IPC payloads, imported files and backups all pass the same validation |
| `src/shared/channels.ts` is the whole IPC surface | Anything not listed is unreachable from a renderer |
| Both windows render with `src/renderer/render/SlideView.tsx` | Preview equals output |

## Decisions

| # | Decision | Alternatives and reason |
|---|---|---|
| ADR-1 | `node:sqlite` (built into Electron's Node) through typed repositories | The brief allows Drizzle "or an approved SQLite persistence layer". better-sqlite3 + Drizzle needs a native addon built separately for Electron, for Jest and for each packaged OS. The built-in module removes that failure mode; FTS5 is included. |
| ADR-2 | No Next.js | The renderer loads from disk. Next's server features have no role; Vite builds static bundles. |
| ADR-3 | FFmpeg as a child process (`ffmpeg-static`), only at import time | Live playback uses Chromium's decoder, so a live service never depends on FFmpeg. |
| ADR-4 | TypeScript 6.0, not 7 | `typescript-eslint` 8 supports `<6.1`. |
| ADR-5 | Private `media://` protocol keyed by asset id | Renderers never see or supply file-system paths for playback. |

## Main-process modules (`src/main/modules`)

ApplicationCore, Database, Songs, Bible, Presentations (with slides), Themes, Media (image, video, audio), Display, LiveOutput, Services, Announcements, ImportExport, Settings, Backup.

Each module exports a class taking its dependencies in the constructor. Modules do not import `electron` except Display, LiveOutput's window host, dialogs and the app bootstrap, so everything else is tested in plain Node.

## Security

- Every window: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no `webview`, navigation and `window.open` denied, all permission requests denied except fullscreen.
- CSP: `default-src 'self'`; media only from `media:`; no remote origins, no inline scripts.
- Each IPC handler checks the sending frame is the operator window's main frame, then parses arguments with the contract schema.
- The audience window has a separate preload with four functions and no access to `invoke`.
- Imported media is identified by its bytes, not its extension. SVG is accepted only without scripts, event handlers, external references or `foreignObject`, and is only ever shown through `<img>`.
- Archives are read entry by entry with size limits; entry names are never used as output paths.
