# Task board

Affected files follow the ownership table in `AGENT_RESPONSIBILITIES.md`. Acceptance refers to `ACCEPTANCE_CRITERIA.md`.

| ID | Objective | Agent | Depends on | Affected files | Expected output | Acceptance | Required tests | Status |
|---|---|---|---|---|---|---|---|---|
| T01 | Contract, slide generation, renderer, tooling | 01 | – | src/shared, src/renderer/render | Compiling contract | A2, A3 | unit | COMPLETED |
| T02 | Bundled public-domain Bibles | 01 | – | resources/bibles, scripts | WEB, KJV JSON | A3 | integration | COMPLETED |
| T03 | Bootstrap, windows, IPC, preload | 05 | T01 | src/main, src/preload | Bootable secure app | A7, A13 | e2e | COMPLETED |
| T04 | Database and library modules | 05 | T01 | src/main/modules | Persistent CRUD | A1, A11 | integration | COMPLETED |
| T05 | Live controller, displays, audience window | 05 | T03 | src/main, src/renderer/output | Reliable output | A6–A10 | unit, e2e | READY_FOR_REVIEW |
| T06 | Media pipeline | 05 | T04 | src/main/modules | Import, convert, serve | A5 | integration | COMPLETED |
| T07 | Import, export, backup | 05 | T04 | src/main/modules | Round trips | A12 | integration | COMPLETED |
| T08 | Shell, menu, live bar, workspace | 02 | T01 | src/renderer/operator | Operable GUI | A6, A14 | e2e | COMPLETED |
| T09 | Slide editor | 02 | T08 | features/editor | Full editor | A4 | e2e | COMPLETED |
| T10 | Songs, Bible, media, services, themes, announcements, settings | 02 | T08 | features/* | All modules | A1–A5, A11 | e2e | COMPLETED |
| T11 | UI audit | 03 | T08–T10 | docs/UI_AUDIT_REPORT.md | Score and findings | A16 | observed run | COMPLETED |
| T12 | Operator E2E suite | 04 | T03–T10 | tests/e2e | Executed workflows A–G | A1–A15 | e2e | COMPLETED |
| T13 | Fixes and regression | 02, 05 | T11, T12 | – | Clean suite | A15, A16 | all | COMPLETED |
| T14 | Packaging | 01 | T13 | electron-builder.yml | Windows installer | A17 | smoke | READY_FOR_REVIEW |
| T15 | Guides and release report | 01 | T13 | README, docs, resources/guide | Verified docs | – | – | COMPLETED |

T05 stays open until the output has run on a second physical display. T14 stays open until the installer has been run.

## Release 0.2 (wave A)

| ID | Objective | Agent | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| T20 | Contract, two-language and cross-chapter logic, translation core | 01 | – | unit tests | COMPLETED |
| T21 | Engine: music window, timers, messages, migration, resolve, engine texts | 05 | T20 | old library opens unchanged; spec above | COMPLETED |
| T22 | GUI: Mongolian, music, timers, messages, two languages, readings | 02 | T20 | every text translated; nothing cut off | COMPLETED |
| T23 | macOS and Linux builds on GitHub Actions | 01 | – | app starts on both | COMPLETED |
| T24 | Judge and operator tests | 03, 04 | T21, T22 | ≥ 90, no critical/high | COMPLETED |

## Release 0.3 (wave B)

PDF and PowerPoint import · phone remote and speaker view · livestream lower third · shared library. COMPLETED, judged 91/100.
