# Bug report

Steps and evidence: `E2E_TEST_REPORT.md` (BUG) and `UI_AUDIT_REPORT.md` (UI).

| ID | Severity | Problem | Status | Regression test |
|---|---|---|---|---|
| UI-001 | High | Enter or the send button could put an unseen slide on air | Fixed, verified by judge | E2E D2 |
| UI-002 | High | An unplanned verse discarded the running service | Fixed, verified by judge | – |
| UI-003 | High | Live buttons moved when "Update live" appeared | Fixed, verified by judge | – |
| UI-004 | High | "On air" was shown with the audience window closed | Fixed, verified by judge | R1, R2 |
| BUG-002 | High | "Present now" on an edited song asked again and did not go live | Fixed | X13 |
| BUG-004 | High | Clicker stopped working after "Jump to" | Fixed | X12 |
| BUG-003 | Medium | Double click created two documents | Fixed | X9 |
| BUG-005 | Medium | Space did not advance after using the display panel | Fixed | X10, X11 |
| BUG-006 | Medium | "Update live" could show the wrong slide | Fixed | X14, unit |
| BUG-009 | Medium | On first start, Ctrl+G sometimes lost the cursor | Fixed | B2 |
| UI-019 | Medium | Importing a service twice duplicated active announcements | Fixed | integration |
| UI-020 | Medium | Double click on Black showed the slide again | Fixed | X19 |
| BUG-001, 007, 008; UI-010 | Low–medium | Messages; Cyrillic song headings | Fixed | B2, X16, X17, unit |
| UI-005–009, 011–016, 018 | Low–medium | See audit | Fixed, verified by judge | – |
| UI-021–024 | Low | Star, section colours, confirmations, wording | Fixed, not re-judged | unit (part) |

## Open

| ID | Severity | Problem |
|---|---|---|
| UI-017 | Low | The page is called "Templates" but holds themes. Kept, because the brief names it so; a subtitle explains it |
| G-1 | Low | Quitting during a media import can leave an unused file in the media folder |
| G-2 | Low | Media left behind by a restore is kept rather than deleted, so the folder can grow |

## 0.2 and 0.3

BUG-101 to 105 and BUG-201 to 208 are fixed; each has an operator test named in `E2E_TEST_REPORT.md`. Two more were found by the first runs on GitHub and fixed: the shared-library race (`sharing.test.ts`, "in the same instant") and the timing of the Enter protection (L7).

| Open | Severity | Problem |
|---|---|---|
| UI-213 | Low | On a tablet, "Next" in the speaker view shows only the first line of the next verse |
| UI-114 | Low | Mongolian wording awaits a native speaker |
| G-3 | Low | The same media file imported separately on two computers appears twice after they start sharing |
