# Integration report

| Interface | Producer → consumer | Checked by |
|---|---|---|
| `contract.ts`, 86 channels | Engine → GUI | Typecheck on both sides; E2E H4 compares the registered handlers with the allow-list and sends invalid arguments |
| `SlideView` | Shared → thumbnails, editor, audience window | E2E checks the same slide in both windows |
| Live state and frames | Main → both windows | Unit tests, E2E D and R |
| `media://` | Main → both windows | Range tests; E2E E1 plays a video in the audience window |
| Packaged resources (Bibles, guide, FFmpeg) | Build → app | Full E2E suite on the packaged app |

Two integration faults were found and fixed: the GUI and the engine each generated their own slide ids (BUG-006), and theme layouts that overlap were corrected only in the GUI, not in the engine. Both now use one shared function.

**Deviation from the brief:** agents worked in one checkout with exclusive file ownership instead of separate branches. Reasons are in `AGENT_RESPONSIBILITIES.md`.
