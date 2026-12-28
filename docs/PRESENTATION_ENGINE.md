# Presentation and live engine

## State machine (`LiveController`, main process)

State: `live`, `screen` (`slides | black | logo | clear`), `playlist`, `index`, `transport`, `output`. Types: `src/shared/live.ts`.

| Command | Effect |
|---|---|
| goLive(playlist, index) | Snapshot, `live=true`, `screen=slides`, opens the output if closed |
| next / previous | Move one slide. Stops at the ends, never wraps. While covered (black/logo/clear) the slide moves underneath and **stays covered** |
| select(index) | Jump. Out-of-range is ignored |
| screen(x) | Cover or uncover. Sending the active cover again restores slides (toggle) |
| update(playlist) | Replace content of the same source. Keeps position by slide id, else by nearest index |
| transport | Play, pause, seek, mute and volume of the current slide's media |
| stop | `live=false`; output shows black |

- **Double-trigger guard:** a `next`/`previous` within `doubleTriggerGuardMs` of the previous accepted one is dropped. `select` and `screen` are never dropped.
- **Auto-advance:** timer owned by main, restarted on each slide change, paused while covered. The last slide of an announcement-only playlist loops to the first; every other playlist stops.
- **Persistence:** after each change `{playlist, index, screen}` is written to `live-session.json` (atomic rename, debounced). Deleted on stop or clean exit. If present at startup, the operator is offered to resume; the app never goes live by itself.

## Audience renderer

- Receives `OutputFrame` only: current slide, next slide (for preloading), cover, logo id. Slide `notes` are blanked in main.
- Background and content are separate layers. If the next slide has the same background it stays mounted, so motion backgrounds do not restart.
- Transitions: cut, fade (through black), crossfade, slide. A new frame during a transition finishes the old one at once; input is never queued behind an animation.
- `prefers-reduced-motion` does not apply here: transitions are content chosen by the operator.
- An error boundary around the slide shows black rather than an error message.
- If the renderer process dies or hangs, main reloads it and resends the frame. After 3 crashes in 30 s it stops retrying and reports `failed`.
