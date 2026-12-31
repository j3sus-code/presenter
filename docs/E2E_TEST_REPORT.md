# E2E test report

## Release 0.3, 30 December 2026

Build tested: the packaged Windows app of commit `705c60b` (`GRACELAND_EXE`). `ff0d10f` and anything later is **not** covered. By reading only: its `server.ts` still has BUG-201.

| | |
|---|---|
| Tests in the complete run | 110: 84 from before 0.3, 3 by the GUI builder (N1 to N3), 23 new. X23 came after the run |
| Passed | **99** |
| Failed because of an app defect | **7** (BUG-201 to BUG-207, marked `test.fail()`) |
| Failed for another reason | **3** (J1, L4, X20; see "Old tests") |
| Skipped | 1 (J3, cannot run on a packaged app) |
| Open defects | 2 high, 2 medium, 4 low |

One complete run, 29.5 min, one worker, no retries, on a computer short of memory. Playwright prints "106 passed, 3 failed", because an expected failure counts as passed. The three failures were then looked into and the tests corrected, and X23 was added for BUG-208; those were run again on their own, **not** as another complete run. `tsc` and `eslint` are clean. Over the one-minute aim: `q-shared-library` 176 s (up to six starts of the app in one test), `p-live-undisturbed` 97 s, `r-documents` 72 s.

### Defects

Each has a correct test marked `test.fail()`. When it is fixed the test reports "Expected to fail, but passed": remove the marker then. Lines are those of `705c60b`.

| ID | Severity | What happens | Cause | Test |
|---|---|---|---|---|
| BUG-202 | **High** | While a PDF or PowerPoint is being imported, the clicker, the keys and the live bar do nothing. The dialog cannot be put aside, only cancelled, and a long file takes minutes. A phone still works | `components/ImportDocument.tsx:57,94` keeps a modal dialog open while working; `lib/overlays.ts:25` and `lib/keyboard.ts:38,62` ignore every key while a dialog is open | P5 |
| BUG-207 | **High** | A service with a Bible reading that was planned before the computer joined does not receive changes from other computers until Graceland is restarted. "1 change waiting" never goes away. Nothing is lost: after a restart the change arrives | `sharing/sharing.ts:254` counts what is waiting before `:264` learns the translation codes, so the service is hashed with its internal translation id; `sharing/library.ts:56` keeps that hash. `sharing.ts:424` then sees a different hash each time and puts the change off. Not seen by the integration tests, because nothing saved in the last 2 s is kept | Q10 |
| BUG-201 | Medium | The operator presses Black and, before the phone has heard of it, the phone presses Black too: the screen is **uncovered**. Same for Logo and Clear | The phone names the screen it wants, but `network/server.ts:201` passes it to `live.ts:228`, which switches a cover that is already on off again | P2 |
| BUG-205 | Medium | Cancelling a PDF import says "Nothing was added", but one page can stay in the media library | `documents.ts:83` tidies up while the page of that moment is still being stored; it is added to the list at `:167`, after the tidying | R3 |
| BUG-204 | Low | Song editor: "Discard" after a version from another computer arrived shows the old words, not the stored ones. Saving from there makes an unnecessary copy; nothing is lost. The announcement and theme editors share the code (not tested) | `lib/draft.ts:17-22` does not take the new version over as the one to go back to; `:35` goes back to the old one | Q9 |
| BUG-203 | Low | After a restore the reason why sharing is off is shown nowhere. The question before the restore does mention it | `sharing.ts:204` writes the sentence into `problems`; `features/settings/SharingSettings.tsx:103` does not show them while sharing is off | Q7 |
| BUG-208 | Low | "Update live" pressed within about a third of a second after saving a second correction sends the first one. The button stays, so a second press corrects it | `stores/workspace.ts:234-242` works out the new version only after 350 ms, and the button meanwhile sends the old one | X23 |
| BUG-206 | Low | Closing Graceland during an import leaves picture files in `media/` and `thumbs/` that belong to nothing | `documents.ts:104` starts deleting without waiting, and the app ends first | R4 |

### What was tested

| ID | Scenario | Result |
|---|---|---|
| N1 to N3 | Written by the GUI builder. N2 now also checks the table, the notes and the clicks; N3 uses a free port instead of a fixed one | Pass |
| O1 | Five wrong codes lock the address out, the right code included; a removed phone loses control at once | Pass |
| O2 | Speaker and remote in Mongolian; notes in the speaker view only; a speaker token refused; livestream empty under black, logo, clear and off air | Pass |
| O3 | From Node: foreign Host and Origin, no or wrong token, 17 paths, 3 MB and chunked bodies, wrong JSON; audience unchanged | Pass |
| P1 | Two phone commands and a key at once are one step; an old show gets 409; phone out of reach, pressed, back; server off and on during the show | Pass |
| P2 | Phone and operator both press Black | **Fail: BUG-201** |
| P3 | Shared folder changed, taken away and returned while live: audience and library unchanged, all caught up after the end, both versions kept | Pass |
| P4 | A 40-page PDF imported while live: no change, no stall over 1 s, a phone command shown within 1.5 s | Pass |
| P5 | Clicker during that import | **Fail: BUG-202** |
| Q1 | A service with song, picture and announcement arrives on a second computer and runs there without the folder | Pass |
| Q2 | Edits on both sides, deletion against edit both ways | Pass |
| Q3 | 24 songs deleted elsewhere: later, restart, keep, delete with a valid backup | Pass |
| Q4 | Folder unplugged, empty, another library, documents removed by hand | Pass |
| Q5 | Process killed while sending and while receiving 400 songs | Pass |
| Q6, Q7 | Restore turns sharing off; the operator is told | Pass; **Fail: BUG-203** |
| Q8, Q9 | A version arrives during an unsaved edit: save; discard | Pass; **Fail: BUG-204** |
| Q10 | Service with a reading, planned before joining | **Fail: BUG-207** |
| R1 | Chosen pages, sharpness, words in the notes, five broken files | Pass |
| R2, R4 | Closed and killed during an import: library; files on disk | Pass; **Fail: BUG-206** |
| R3 | Import cancelled at different moments | **Fail: BUG-205** |
| X23 | "Update live" right after a second correction | **Fail: BUG-208** |
| H8 | A library in the 0.2 format opens, runs and can be shared (H7 does the same for 0.1) | Pass |

Two computers ran one after the other. In P3, Q8, Q9 and Q10 the other computer is a file written in the app's own format.

### Old tests

- **J1** failed because the Presentations page now names PDF, which is intended. PDF, OBS, Wi-Fi and similar names are allowed now, and the two new settings pages are searched as well.
- **L4** failed in the complete run and passed twice alone: its 7-second countdown was over before the slow computer had the song on air. It is 15 seconds now.
- **X20** failed in the complete run and passed twice alone: it met BUG-208. It waits a moment now; the defect has its own test, X23.
- **J3** is skipped on a packaged app, which takes no code to run first. It passed on `out/`, whose main program is identical to the packaged one.
- `pastGuard` waits 300 ms instead of 200, because `ff0d10f` raises the double-press guard to 250 ms. `startAgain` starts the packaged app when that is tested.

### Not covered

- PowerPoint as exact pictures: not run on purpose, because LibreOffice was open with the owner's document
- A real phone, Wi-Fi, the Windows firewall question and OBS. The server was only used with "This computer only"
- Two computers writing at the same moment in the real app (covered by the integration tests), and a real network or cloud folder
- How the pages look, a second display, macOS and Linux
- The libraries of H7 and H8 are written with the old schemas, not by the old programs

---

## Release 0.2, 30 December 2026

Build tested: `out/` of 08:05, which is commit `6737098`. The source moved on to `06433e9` while testing went on and `out/` was not rebuilt, so **nothing here is evidence about `06433e9`**. Run the suite again on the release build.

| | |
|---|---|
| Tests | 81: 59 from 0.1 and 22 new |
| Passed | **76** |
| Failed because of an app defect | **5** (BUG-101 to BUG-105, marked `test.fail()`) |
| Skipped, retried, flaky | 0 |
| Open defects | 2 high, 1 medium, 2 low |

One complete run at 08:32 local time, 12.8 min, one worker, no retries. Playwright prints "81 passed" because an expected failure counts as expected; **the true figure is 76 passed, 5 failing**. `tsc` and `eslint` are clean. `k-music` takes 68 s and `l-messages-and-timers` 76 s, slightly over the one-minute aim, because time itself is tested there.

### Defects

Each has a correct test marked `test.fail()`. When it is fixed the test reports "Expected to fail, but passed": remove the marker then. Lines are those of `6737098`.

| ID | Severity | What happens | Cause | Test |
|---|---|---|---|---|
| BUG-103 | **High** | Pressing Enter twice in the message, countdown or sermon panel: the first shows the message, the second is "Go live / send slide". On air the congregation gets the next slide. Off air, with slides loaded, **Graceland goes live**. Happens with 0 to 250 ms between the presses, when the panel was opened with the mouse | `closeTool()` runs as soon as the first Enter is handled (`shell/tools/MessageTool.tsx:41`, `CountdownTool.tsx:38`, `SermonTool.tsx:23`), focus returns to the strip's button, and `lib/keyboard.ts:47-51` gives Enter on a control last used with the mouse to the live shortcut | L7 |
| BUG-104 | **High** | Double-clicking "End live session" ends the show and puts a slide back on air at once | The dialog closes on the first click; the second lands on the slide behind it, and `features/workspace/SlideGrid.tsx` sends on double-click. The double-click handler is the same in 0.1.1, so this is probably older than 0.2; 0.1.1 was not run | X21 |
| BUG-102 | Medium | A Mongolian computer starts in English. The first start never follows a Mongolian system, against `TRANSLATION.md` | `main/index.ts:52,54` use `app.getLocale()`, which only returns languages Chromium ships, and Mongolian is not one: `electron --lang=mn` answers `en-US`, `--lang=fr` answers `fr`. `app.getPreferredSystemLanguages()` does list `mn`. Tested with the system's answers replaced, not on a Mongolian Windows | J3 |
| BUG-105 | Low | With the message, countdown or sermon panel open, clicking another of these buttons only closes the first. A second click is needed | The new panel opens, then the closing one returns the focus to its own button; the new one takes that as a click outside and closes (seen in this order within 15 ms). `shell/tools/parts.tsx:20-22` | X22 |
| BUG-101 | Low | In Mongolian, the names a screen reader gets for the move, length and "…" buttons of a service item keep the stored English title: "Зөөх: Closing prayer" | `features/services/ServiceEditor.tsx:57,67,68` use `item.title` instead of `shownName(item.title)` | J4 |

### What was tested

| ID | Scenario | Result |
|---|---|---|
| J1 | Switch to Mongolian with an unsaved song edit; live bar, 7 pages, song editor, 7 settings sections and 3 panels searched for English left over; restart | Pass |
| J2 | A plan made in English, run in Mongolian: titles, section names and countdown on the audience screen; lyrics pasted with headings in both languages; keys, black, end | Pass |
| J3 | First start on a Mongolian computer | **Fail: BUG-102** |
| J4 | No English in the service plan, screen reader names included | **Fail: BUG-101** |
| K1 | Import, play; slides change, audience window closed, operator window reloaded; next, previous, repeat, play once, fade; Electron confirms that sound is made | Pass |
| K2 | Ducking: the player's real volume goes 0.60 to 0.09 and back; mute, black, end; the slide's own clip plays | Pass |
| K3 | A service item starts the music, another stops it, forwards and backwards | Pass |
| K4 | File missing from disk skipped and named; deletion of a queued file refused | Pass |
| L1 | Message: bar, moving, top and bottom, 10 s, until cleared, ready-made text, too long; black hides it, logo and clear do not | Pass |
| L2 | Typing never reaches the live keys; a bouncing Enter shows one message | Pass |
| L3 | Message and full countdown off air; ±1 min, pause, closing words; black and logo; going live | Pass |
| L4 | Corner countdown ending at zero; until a time of day; past time refused; from the service plan | Pass |
| L5 | Sermon timer: warning, over time, reload; absent from the audience window's page and from every frame sent to it | Pass |
| L6 | Process killed while live: message, countdown and timer resume; End clears the first two, not timer and music | Pass |
| L7 | Enter twice in a panel | **Fail: BUG-103** |
| M1 | Song in two languages of equal and unequal length, theme change and correction on air, switched off | Pass |
| M2 | KJV with WEB, alone and in a service; "Update live" keeps the place | Pass |
| M3 | John 3:36-4:3 typed, by Shift-click, from the history, in a service after a restart; over 200 verses refused | Pass |
| H7 | A 0.1 library opens, everything is there, its service runs, a second language can be added; the copy made first is still 0.1 | Pass |
| X20 | Everything at once: music, countdown, timer, message, language switch, correction, black, end | Pass |
| X21, X22 | Double-click on "End live session"; from one panel to another | **Fail: BUG-104, BUG-105** |

Also checked once by hand, not kept as a test: a copy of the real 0.1 library on this computer (1,567 songs, 5,076 sections). After opening in 0.2 all songs, sections, arrangements and service items were identical, and a song went on air. The original was only read.

### Old tests

All 59 pass and none was changed. Four shared steps in `support/ui.ts` (song saved, document saved, on air, off air) now accept the Mongolian text as well as the English. No test was flaky in the complete run; the new tests have run only one to four times each, so that says little about them yet.

### Not covered

- A second display, a projector, real speakers, and how the audience screen looks (assertions read its page, not pictures)
- The quality of the Mongolian wording, and a real Mongolian Windows
- Restoring a backup while music plays or a message is up; crash of the hidden music window; the three-crash limit of the music
- A countdown across midnight; a computer that slept
- The local network pages and the shared library (design only so far), the packaged app, macOS and Linux
- H7's library is written with 0.1's own schema and row format, not by running the 0.1 program

---

## Release 0.1

> **Release run, 28 December 2026, commit `ef571a4`, packaged Windows app: 59 passed, 0 failed, 0 skipped, 0 retried (7.7 min, 2 workers).** All eight defects below are fixed and their tests now pass without markers. One test was added (X19). The rest of this report describes the first run, on `3d88b16`.
>
> A later run on `ca4e269`, after OpenLP import and vertical Mongolian text were added: 58 of 59 passed; X12 failed once, then passed 10 of 10 repeats.
>
> To repeat it on a packaged app, set `GRACELAND_EXE` to the path of `Graceland.exe`.

Independent operator simulation and E2E test, 2026-12-28.

## Result

| | |
|---|---|
| Test cases executed | 58 |
| Passed | **50** |
| Failed because of an app defect | **8** (BUG-001 to BUG-008, marked `test.fail()`) |
| Skipped | 0 |
| Open defects | 2 high, 3 medium, 3 low. No critical |

Playwright prints "58 passed" because an expected failure counts as expected. **The true figure is 50 passed, 8 failing.** When a defect is fixed its test reports "Expected to fail, but passed": remove the `test.fail()` line then.

**The build tested is not the current source.** `out/` was built at 13:27:22 and matches commit `3d88b16`. While testing went on, the source moved to `db5855d` (UI audit fixes, 29 files under `src`), and `out/` was not rebuilt. Nothing here is evidence about `db5855d`. Rebuild and run the suite again before using it for release; some selectors and texts may need to follow the new interface.

## Environment

- Windows 11 Pro 10.0.26200, one physical display 1920×1200 at 100%, 16 logical processors, about 1.6 GB RAM free, another agent working at the same time
- Electron 45.8.2, Playwright 1.66.1, Node 22.22.2
- Final run: 14:27 local time, 11.5 min, one worker, no retries. `tsc` and `eslint` clean

## How to run

```
npm run build
npx playwright test --workers=1                 # everything
npx playwright test --workers=1 -g "F1"         # one test
```

Each test starts the real app with its own data folder in the temp directory (`GRACELAND_DATA_DIR`) and removes it afterwards. Native file and message boxes are replaced; everything else is clicks, typing and keys. Assertions are made on the DOM of the real audience window. Two waits are fixed on purpose: 200 ms between deliberate Next presses (the double-press guard is 150 ms) and 80 ms after a drag (the drag library swallows clicks for 50 ms). `config.workers` is 2; one was used because of memory. Files take 17 to 75 s; three are slightly over a minute.

## Results by workflow

"As expected" means the actual result was the expected one. Evidence is the test with that ID in the named file.

### A. Songs: `a-songs.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| A1 | Paste lyrics, type more, move a section by keyboard, save, restart, search a lyric | Same song, new order | As expected | Pass |
| A2 | Make presentation, reopen, present, next, back | Audience follows | As expected | Pass |
| A3 | Mongolian lyrics with Ө and Ү, search in other case, present | Text unchanged on screen | As expected | Pass |
| A4 | Favourite, arrangement, leave with unsaved changes, delete | Asked first; list correct | As expected | Pass |

### B. Bible: `b-bible.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| B1 | Pick translation, book, chapter, verses with Shift and Ctrl; present in KJV, then WEB | Right words, translation named | As expected | Pass |
| B2 | `John 3:16-18`, `ps 23:1,4-6`, `1 Cor 13:4-7`, `Rom 8:28`, nonsense | Found, or "Not found" | As expected in the final run (see Reliability) | Pass |
| B3 | `John 3:99` | A message | Chapter opens, nothing selected, no message | **Fail: BUG-001** |
| B4 | Search words, make presentation, edit, present | Edit on screen | As expected | Pass |

### C. Presentations: `c-presentations.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| C1 | Text, picture, background, three slides, drag, undo, redo, restart, present | All kept; picture decoded | As expected | Pass |
| C2 | Copy, paste, duplicate, select all, delete, undo ×3 | One step at a time | As expected | Pass |
| C3 | Move, resize, nudge, undo, theme to all, rename, duplicate, delete | As described | As expected | Pass |

### D. Live: `d-live-controls.spec.ts`, `d-live-recovery.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| D1 | Go live, next, previous, jump, black, clear, logo, restore, end | Audience window changes each time | As expected | Pass |
| D2 | All default keys; the same keys while typing; keys sent to the audience window | Work; ignored in a text field | As expected | Pass |
| D3 | Two instant presses, deliberate presses, held key, last slide | One slide; two; one; stops | As expected | Pass |
| D4 | Correct a slide on air, "Update live" | Audience waits, then same slide | As expected | Pass |
| D5 | Same for a song | Same | As expected | Pass |
| D6 | Inspect audience DOM and every message it receives | No controls, no notes | As expected | Pass |
| R1 | Kill the audience renderer; three times in a row | Same slide returns; then told, reopening works | As expected | Pass |
| R2 | Close the audience window while live | Told in words; same slide on reopening | As expected | Pass |
| R3 | Reload, then crash, the operator window while live | Audience unaffected, control returns | As expected | Pass |
| R4 | Kill the process, start again | Resume offered, never automatic, same slide | As expected | Pass |
| R5 | Close Graceland while live | Asks; both answers behave | As expected | Pass |
| R6 | Display list, open, full screen, Escape, identify, close | As described | As expected on one display | Pass |

### E. Media: `e-media.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| E1 | Import picture, video, sound; delete the originals; preview; present; pause, seek, mute, black | Originals' SHA-256 unchanged; `currentTime` advances | As expected | Pass |
| E2 | Text as `.png`, corrupt MP4, SVG with script, SVG with `onload`, empty file, one good SVG | Five reasons, one import, files unchanged | As expected | Pass |
| E3 | Video on a slide, picture as background, delete a file that is live | Usage listed, deletion refused | As expected | Pass |

### F. Services: `f-services.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| F1 | Every item type, drag to reorder, notes, restart, run first to last slide | Every slide in order, notes not shown | As expected | Pass |
| F2 | Save as template, new from template, remove, undo, redo | Template unchanged | As expected | Pass |
| F3 | Delete a used song, start, replace while live | Flagged, blank slide, replaced after "Update live" | As expected | Pass |

### G. Offline: `g-offline.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| G1 | Session offline; songs, Bible, live, save, restart; watch sockets and requests | No attempt at all | None seen; a deliberate socket was seen, so that watcher works | Pass |
| G2 | http, https, ws, wss from both windows; a bare window to https | All refused | Refused; `ERR_BLOCKED_BY_CLIENT` | Pass |

### H. Data and security: `h-data.spec.ts`, `h-security.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| H1 | Back up with media, change and delete, restore | Exactly as before | As expected | Pass |
| H2 | Truncated, scrambled, foreign backup; restore while live | Refused, nothing lost | As expected | Pass |
| H3 | Export, delete, import: presentation with picture, song, theme; fake file | Same content; refused | As expected | Pass |
| H4 | Node globals, `window.open`, navigation, channel list, bad arguments, media paths | Absent, blocked, only listed, refused | As expected (see limits below) | Pass |
| H5 | Every page, settings section and menu | No console or log error | As expected | Pass |
| H6 | Help > User guide | Guide opens | As expected | Pass |

### I. Settings, themes, announcements: `i-settings-themes-announcements.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| I1 | Bind N, try Ctrl+S, move B, remove →, restart, reset | Works, refused, asks, kept, reset | As expected | Pass |
| I2 | Duplicate theme, edit, use for a song and as default; one-click live | Colour and size on screen | As expected | Pass |
| I3 | Active, scheduled, expired; watch the loop; black | Only active, loops, held when covered | As expected | Pass |

### X. Impatient volunteer: `x-*.spec.ts`
| ID | Steps | Expected | Actual | Status |
|---|---|---|---|---|
| X1 | Hammer buttons and keys | Both windows agree | As expected | Pass |
| X2 | Delete the song, then presentation, on air | Audience unaffected | As expected | Pass |
| X3 | Add slides before, then delete, the slide on air; update | Same slide, then nearest | As expected | Pass |
| X4 | Leave the page or close the app straight after typing | Nothing lost | As expected | Pass |
| X5 | Close with an unsaved song | Asks, saves | As expected | Pass |
| X6 | 200 slides: open, jump, duplicate to 400 | No delay (jump command under 500 ms) | As expected | Pass |
| X7 | Esther 8:9 KJV | Whole verse, no overflow | As expected | Pass |
| X8 | Song without lyrics | Cannot present; warning in service | As expected | Pass |
| X9 | Double click on "create" | One document | Two | **Fail: BUG-003** |
| X10 | Space after Black, Restore, a slide, the status | Next slide | As expected | Pass |
| X11 | Space after closing the display panel | Next slide | Slide does not move | **Fail: BUG-005** |
| X12 | Page Down after "Jump to" | Next slide | Slide does not move | **Fail: BUG-004** |
| X13 | "Present now" on an edited announcement or song | On air | "Save changes?" appears | **Fail: BUG-002** |
| X14 | Correct a song on air and add words before it | Corrected slide stays | Another slide is shown | **Fail: BUG-006** |
| X15 | The same inside a service | Corrected slide stays | As expected | Pass |
| X16 | Save a song with 120 verses | A sentence for a person | Validator text | **Fail: BUG-007** |
| X17 | Start the default service without announcements | No failure message | "could not be loaded" | **Fail: BUG-008** |
| X18 | Start Graceland twice while live | First one unaffected | As expected | Pass |

## Defects

Line numbers are for `3d88b16`. Causes are from reading the code; no fix was tried. The lines at fault are unchanged in `db5855d`, except as noted under BUG-008.

### BUG-002 "Present now" on edited words asks "Save changes?" instead of going live
- **Severity:** High. **Priority:** P1
- **Steps:** Open a saved announcement or song, change the text, click Present now.
- **Expected:** It is saved and goes live.
- **Actual:** It is saved (the button says "Saved"), but the question appears and nothing goes live until it is answered.
- **Frequency:** Edited announcements 11 of 11. Edited songs 22 of 30, fewer on a loaded computer. "Load slides" and "Make presentation" do the same. X13 delays drawing by 40 ms so that the order is always the same.
- **Probable cause:** `lib/draft.ts:25-29` and `stores/nav.ts:39`. `commit()` resolves before React has drawn again, and the leave guard still reads the old `dirty` value, which is refreshed only in an effect. `loadRun` then calls `go`, which asks (`nav.ts:30`).

### BUG-004 After "Jump to", the clicker and every live key stop working
- **Severity:** High. **Priority:** P1
- **Steps:** Run a service live. Pick an item in "Jump to", click Send slide, press Page Down.
- **Expected:** Next slide.
- **Actual:** The slide on air does not move. The keys change the list instead: in a separate probe, Page Down and → moved the list from item 4 to 7 to 8 while the audience stayed on slide 4, and B did not black the screen. It lasts until something else takes the focus. The Next button works.
- **Probable cause:** `features/workspace/WorkspacePage.tsx:116` leaves the focus in the list, and `lib/keyboard.ts:7,16` treats every `select` as typing.

### BUG-003 A double click on a create button makes two documents
- **Severity:** Medium. **Priority:** P2
- **Steps:** Double-click Create presentation, Create service, or Make presentation.
- **Expected:** One document. **Actual:** Two with the same name, for all three.
- **Probable cause:** no in-flight guard in `shell/DialogHost.tsx:62`, `features/services/ServicesPage.tsx:31`, `features/songs/SongPreview.tsx:64`. The Bible page has the same pattern and was not tested.

### BUG-005 Space does not advance after the display panel or a switch was used
- **Severity:** Medium. **Priority:** P2
- **Steps:** While live, open the audience display panel, press Escape, press Space.
- **Expected:** Next slide. **Actual:** The slide does not move. In a probe, Space after clicking "Move on automatically" switched that setting back off, also without advancing.
- **Probable cause:** focus stays on the control (`shell/OutputPopover.tsx:52`; Radix returns it there on close) and `lib/keyboard.ts:31` leaves Space to a focused button or switch. → and Page Down are not affected by that rule.

### BUG-006 "Update live" can show the wrong slide after a song is corrected
- **Severity:** Medium. **Priority:** P2
- **Steps:** Present a song from its page, go to verse 2. Correct verse 2 and add a slide's worth of words to verse 1. Save, Update live.
- **Expected:** Corrected verse 2. **Actual:** The end of verse 1 is on the audience screen.
- **Probable cause:** `features/songs/SongPreview.tsx:41` builds slides with random ids. `stores/workspace.ts:184` carries ids over only for slides with unchanged text, so `main/modules/live.ts:129` falls back to the position. A song inside a service has stable ids and is right (X15).

### BUG-001 A verse that does not exist gives no message
- **Severity:** Low. **Priority:** P3
- **Steps:** Bible, `John 3:99`, Enter.
- **Expected:** "Not found", as in the service's passage picker. **Actual:** John 3 opens with nothing selected.
- **Probable cause:** `features/bible/BiblePage.tsx:125-130` checks only that the reference can be read.

### BUG-007 Technical message when a song has too many sections
- **Severity:** Low. **Priority:** P3
- **Steps:** Paste 120 verses, use them, save.
- **Expected:** A plain sentence, ideally already when pasting. **Actual:** "That could not be saved. sections: Too big: expected array to have <=100 items". The song is not saved; the text stays in the editor.
- **Probable cause:** `main/core/errors.ts:26,32` shows the validator's text.

### BUG-008 No announcements this week is reported as a loading failure
- **Severity:** Low. **Priority:** P3
- **Steps:** New service from the supplied template, no announcements, Start service.
- **Expected:** Nothing alarming. **Actual:** "Some items could not be loaded" and "1 item could not be loaded", every week a church has none. It teaches operators to ignore a warning that matters.
- **Probable cause:** `main/modules/playlists.ts:167` puts it among the load warnings; heading in `WorkspacePage.tsx:120`, toast in `stores/workspace.ts:97`. In `db5855d` that toast text is gone from `workspace.ts`; the heading remains.

## Reliability of the suite

- The complete suite was run twice in its present scope. The first run had one unexpected failure, A1: the test pressed an arrow key twice while moving a section. That was a fault in the test, and it is corrected. That run also showed that X12 and X13 failed at the wrong step, so both were rewritten; every expected failure now fails for the reason written on it. The second run is the one reported.
- **B2 failed once in an earlier partial run and the reason was not captured.** The test now waits for the verses to appear before typing, and it has not failed since. One possible cause is in the app: `BiblePage.tsx:126` looks a reference up in an empty list until the books have loaded and would say "Not found". This was not reproduced.
- X13 changes the timing of drawing (above). All other tests run the app as it is.

## NOT TESTED

- **A second physical display:** automatic full screen on a projector, unplugging and reconnecting, resolution or scaling changes, output never covering the controls (criterion A10). Only unit tests cover the rules
- Anything in `db5855d`; the packaged and installed app (criterion A17); macOS and Linux
- A real power cut or a hung (rather than killed) audience renderer; full disk; damaged library at startup; upgrade from an older library
- Sound actually heard, picture quality, dropped frames, and how smooth transitions look. Only playback state was checked
- Formats that need conversion (MOV, MKV, AVI, HEVC, WMV, BMP, TIFF, WMA), large or long files, dropping files onto the window, collections, media missing from disk
- PowerPoint import; song import from text or OpenLyrics; import of a Bible translation; service export and import
- A real clicker; keys were sent by software. macOS shortcuts; a Cyrillic keyboard layout
- An unlisted IPC channel being called: page code has no way to name one, so main's table of answered channels was compared with the list instead
- Network use by child processes (FFmpeg); G1 watches the main process and the session only
- Accessibility with a screen reader, zoom levels, small windows, sessions of several hours, memory growth
