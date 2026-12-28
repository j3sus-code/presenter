# Acceptance criteria

Each row needs evidence from an executed test or an observed run. Results are recorded in `RELEASE_READINESS.md`.

| ID | Criterion |
|---|---|
| A1 | Create, edit, search, favourite, reorder sections and delete a song; it is there after restart |
| A2 | A song becomes slides with the chosen lines per slide; no word is ever split |
| A3 | Typing `John 3:16-18` offers the passage; slides name the translation |
| A4 | Slide editor: add, duplicate, delete, reorder, copy, paste, undo, redo, themes, all element types |
| A5 | Valid media imports and plays; a disguised or corrupt file is refused with a reason; originals are unchanged |
| A6 | Go live, next, previous, jump, black, logo, clear and restore each change the audience window as specified |
| A7 | Audience window never contains editor UI or operator notes |
| A8 | Two fast presses of Next move one slide (inside the guard time) |
| A9 | Killing the audience renderer restores the same slide without operator action |
| A10 | Losing the audience display never puts output over the operator's controls |
| A11 | Service with every item type runs from start to end |
| A12 | Backup, change data, restore: data matches the backup; a damaged backup is refused and nothing is lost |
| A13 | All of the above with no network; the app makes no network request |
| A14 | Shortcuts work, are configurable, and never fire while typing |
| A15 | Typecheck, lint, unit, integration and E2E pass |
| A16 | UI judge score ≥ 90 with no open critical or high finding |
| A17 | The packaged Windows app starts and passes a smoke test |
