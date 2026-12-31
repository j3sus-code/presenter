# Desktop architecture

| Process | Entry | Privileges |
|---|---|---|
| Main | `src/main/index.ts` | Files, SQLite, FFmpeg, displays |
| Operator window | `operator.html` + `preload/operator.ts` | Channels in `channels.ts` only |
| Audience window | `output.html` + `preload/output.ts` | Receive frames, report playback progress |

**Data folder:** Electron's `userData`, or `GRACELAND_DATA_DIR` for portable installs and tests. One running instance per data folder.

**Start-up:** single-instance lock → open and migrate database → register `media://` and IPC → show operator window → load bundled Bibles in the background → offer to resume an interrupted live session.

**Shutdown:** closing the operator window while live asks for confirmation; then the output closes, FFmpeg jobs are killed and the database is checkpointed.
