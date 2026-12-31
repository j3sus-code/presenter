# Release readiness: 0.3.1

**0.3.1 (31 December 2026): pre-release.** Lyric search in two more places, faster pages, search and start, and a clear message when the display is unplugged. The complete suite passed on GitHub; the three tests for a second screen passed on a real monitor during development, not on the finished download. What follows was written for 0.3.0 and still holds, except that a real second monitor, and pulling its cable during a show, have now been tried. A projector has not.

**Decision (30 December 2026): pre-release, for trying out and rehearsing.** It contains 0.2 and 0.3. No critical, high or medium defect is open.

| Gate | Result |
|---|---|
| Type check, lint | Clean |
| Unit and integration tests | On Windows, macOS and Linux, by GitHub Actions |
| Operator tests (117) | Divided over ten machines by GitHub Actions; the release is made only from a run in which every part passed |
| Packaged app | Tried on Windows, macOS (Apple and Intel) and Linux with twelve operator tests each |
| UI judge | 0.2: 91/100. 0.3: 91/100 (`UI_AUDIT_0.2.md`, `UI_AUDIT_0.3.md`) |

The first runs on GitHub found two defects that had never shown on the development computer: two computers saving the same document in the same instant could stay different without a word, and the protection against a second Enter depended on timing. Both are fixed and have tests.

## Never tested

A real projector or second display · a real phone, real Wi-Fi, scanning the QR codes · OBS · audible sound · "Exact pictures" with Microsoft PowerPoint, and with LibreOffice on macOS and Linux · real cloud or network folders for the shared library, and two computers running at once · sessions of several hours · a screen reader · running the installers themselves.

The Mongolian wording has not been fully reviewed by a native speaker.

## Before relying on it

1. Rehearse a whole service with the real projector, sound and clicker, including unplugging the projector.
2. Connect the phones on the church's own Wi-Fi, and see that they still work an hour later.
3. Read the Mongolian texts you will use.
4. For the shared library: make a backup with media on every computer first.

---

# Release readiness: 0.1.0

**Decision (28 December 2026): ready for a supervised trial, not yet for an unattended Sunday service.** No critical, high or medium defect is open. What blocks a full release is that nobody has run it on a real projector yet.

Tested build: commit `ca4e269`, packaged for Windows x64. Later commits change only documents.

| Gate | Result |
|---|---|
| TypeScript, ESLint | Clean |
| Unit tests | 130 passed |
| Integration tests (real SQLite, FFmpeg, files) | 129 passed |
| E2E, run against the packaged app | 58 of 59 passed. X12 failed once and then passed 10 of 10 repeats; see below |
| UI judge | 90/100, no critical or high finding. Two medium and four low findings were fixed afterwards and are **not** re-scored |
| `npm audit`, runtime dependencies | 0 known vulnerabilities |

**X12 (jump to another service item, then use the clicker):** the native drop-down closed without taking the choice, before the part of the test that uses the clicker. The likely cause is the second test app taking window focus; this is not proven. The previous full run, before OpenLP import and vertical Mongolian were added, passed 59 of 59.

## Acceptance criteria

| ID | Status | Evidence |
|---|---|---|
| A1–A4 | Pass | E2E A, B, C, X |
| A5 | Pass | E2E E1, E2; integration media tests |
| A6–A9 | Pass | E2E D1–D6, R1–R5 |
| **A10** | **Partly** | Display logic tested with simulated displays only; one physical display was available |
| A11 | Pass | E2E F1 |
| A12 | Pass | E2E H1, H2; rollback in integration tests |
| A13 | Pass | E2E G1, G2 |
| A14 | Pass | E2E I1, X10–X12 |
| A15 | Pass | Table above |
| A16 | Pass, narrowly | `UI_AUDIT_REPORT.md` |
| **A17** | **Partly** | The packaged app passes the full suite. The installer was built from it but has not been run |

## Do these before relying on it

1. Connect a real projector. Check fullscreen on the right screen, then unplug and reconnect it while live.
2. Install from the installer on the computer the church will use.
3. Play your own videos through your own sound system. Tests confirm that video plays, not how it looks or sounds.
4. Rehearse a complete service, at full length, with the clicker you will use.

## Never tested

A second physical display · a frozen (not crashed) audience window · sessions of several hours · editing traditional Mongolian text on the canvas (it displays vertically, but is typed horizontally) · native file dialogs and dragging files from Explorer · a screen reader · macOS and Linux · PowerPoint files saved by PowerPoint itself (one written by python-pptx is tested) · OSIS and Zefania files other than small hand-made samples.

## Before distributing to others

- The installer is unsigned: Windows will warn. Needs a code-signing certificate.
- The bundled FFmpeg is GPL-3.0; meet its terms or use an LGPL build.
- "Graceland" has had no trademark search.
- Electron marks `node:sqlite` as experimental; re-run the integration tests with every Electron upgrade.

## 0.1.1 (30 December 2026)

Adds the MIT License to the installer; the app's own code is unchanged from 0.1.0. Checked with type check, lint, 130 unit tests and 7 operator tests on the packaged app (B2, D1, E1, H5, H6, R1, X12), all passed. The full operator suite was not repeated. The limits above still apply.
