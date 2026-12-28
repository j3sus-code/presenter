# UI audit report

Independent review by Agent 03 (UI Judge). The reviewer did not build the app and changed no app code.

## Round 1

- **Date:** 2026-12-28
- **Build:** commit `c9dcb0b`, using the existing `out/` folder (built 13:27, not rebuilt by the reviewer). `HEAD` was `b32cef2` when the report was written; that commit adds guides, a README and a guide script only, and no file under `src/` changed.
- **Verdict: NOT PASSED, 76/100.** Four high findings are open. Pass needs 90 or more and no open critical or high finding.

### Method

The built app was driven with Playwright `_electron` against a fresh data folder. Each state was screenshotted and looked at, and behaviour was checked against `live.state`, not only against the picture.

- **Content:** 39 songs (one with a 140-character title, one in Mongolian Cyrillic), a 34-item, 168-slide service containing one deleted song, 13 dated services, a 10-slide presentation, announcements up to 625 characters, and generated pictures, video and audio. The bulk content was seeded through the app's own IPC API. One song, one presentation, one service and one announcement were made through the interface.
- **Sizes:** every main page at 1100x700, 1440x900 and 1920x1080, except that the empty-list and live states were mostly seen at 1440x900.
- **Measurements:** computed text contrast with alpha blending, control sizes, unnamed controls (own DOM check, not axe-core), clipping past the window edge, live bar button positions, and overlap between toasts and controls.
- **Keyboard:** 40 to 45 Tab steps on Home and on the workspace, focus after dialogs close, reordering, slider keys.

### Not assessed

- A second display: only one was connected. Full screen, moving between displays, unplugging and reconnecting were not run.
- Native file dialogs: import and export of songs, PowerPoint, Bibles and services, and creating or restoring a backup.
- A real screen reader, a real clicker, high contrast mode, Windows display scaling, macOS and Linux.
- Video smoothness, sound, and transitions. Only still frames were seen.
- Not every control was pressed. Not exercised: Identify, element drag, resize and rotate on the canvas, theme application, arrangements, collections, favourites, shortcut recording, zoom, and most menu commands (their labels and enabled state were read, not run).
- Renderer crash recovery and a failed save.

### Score

| Area | Score | Reasons |
|---|---|---|
| Visual design | 17/20 | Calm, coherent, and colour is kept for state as the design system promises. Slides look good. Long names cut without an ellipsis, and Settings spends a lot of space. |
| Usability | 15/20 | Good empty states, plain wording and useful delete warnings. Added items land at the end of the plan, and closing a dialog loses your place. |
| Presentation workflow | 12/20 | Next, Black, Clear, Logo, Restore and Update live all worked. But the wrong slide can go to the screen from another page, an unplanned verse loses the place in the service, and the main buttons move. |
| Functionality | 17/20 | No console errors in any run, and the resume offer after a forced stop appeared correctly. One broken action (UI-009) and one ineffective control (UI-008). |
| Accessibility | 7/10 | No unnamed controls, visible focus rings, sensible Tab order, keyboard reordering works. Focus is lost after dialogs, and "On air" text misses AA contrast. |
| Consistency | 8/10 | Shared components and spacing. "Theme" and "template" are mixed, and page headers differ. |
| **Total** | **76/100** | |

### Summary

| ID | Severity | Where | Problem | Status |
|---|---|---|---|---|
| UI-001 | High | Live bar, all pages | Send slide / Enter sends a slide that is not visible | OPEN |
| UI-002 | High | Workspace, services | An unplanned song or verse loses the place in the service | OPEN |
| UI-003 | High | Live bar | "Update live" pushes the buttons 79 px; Send slide lands where Black was | OPEN |
| UI-004 | High | Live bar, preview | Red "On air" stays when the audience window is closed | OPEN |
| UI-005 | Medium | All dialogs | Focus is lost when a dialog closes | OPEN |
| UI-006 | Medium | Presentation editor | Placeholder "Title" and "Text" are shown to the congregation | OPEN |
| UI-007 | Medium | Service planner | Added items always go to the end | OPEN |
| UI-008 | Medium | Media transport | Arrow keys on the position slider have no useful effect | OPEN |
| UI-009 | Medium | Announcements | Present now on an empty new announcement gives a wrong error | OPEN |
| UI-010 | Medium | Paste lyrics | Cyrillic headings become lyrics on screen | OPEN |
| UI-011 | Medium | Live colour | "On air" text contrast is 4.34:1 | OPEN |
| UI-012 | Low | Toasts | Toasts cover page controls (not the live bar) | OPEN |
| UI-013 | Low | Workspace info panel | Does not say it describes the next slide | OPEN |
| UI-014 | Low | Service planner | Missing item warning does not say which item | OPEN |
| UI-015 | Low | Presentation title | Cut at 448 px with free space beside it | OPEN |
| UI-016 | Low | Media picker | Opens with focus on Close, not search | OPEN |
| UI-017 | Low | Wording | Several inconsistent or wrong labels | OPEN |
| UI-018 | Low | Announcements | Long text shrinks to 31 px with no warning | OPEN |

### Findings

#### UI-001: Send slide and Enter act on a slide the operator cannot see
- **Where:** live bar, on every page except the workspace. **Severity:** high. **Status:** OPEN
- **Description:** the red button and the Enter key always use the workspace's selected slide, even when another page is open. Nothing on the bar says which slide that is.
- **Expected:** the operator can always see what the button will send.
- **Actual:** (a) with the service on slide 5 and slide 13 selected, I opened Songs and chose "Amazing Grace". The tooltip read "Send the selected slide to the screen". Pressing Send slide put service slide 13 on air. (b) Off air, on the Service Planner, I opened "Bible passage" by keyboard, pressed Esc, then Enter. The app went live with the loaded service.
- **Correction:** in `shell/LiveBar.tsx`, name the target on or beside the button when the page is not `workspace` (for example "Send: How Deep..., slide 13"), or make the button open the workspace first. In `lib/keyboard.ts`, run `goLive` from Enter only when the page is `workspace`. Next, Previous and the cover keys can stay global.
- **Acceptance:** on every non-workspace page, Enter never changes `live.state`. The button either names the slide it will send or does not send. Automated test for both.

#### UI-002: An unplanned song or verse loses the place in the service
- **Where:** `stores/workspace.ts` (`loadRun`, `loadService`), Bible and Songs "Present now". **Severity:** high. **Status:** OPEN
- **Description:** User flow 3 (an unplanned verse during a service) has no way back.
- **Expected:** after the verse, one action returns to the service at the slide where it was left.
- **Actual:** with the service on slide 28 of 168, presenting Romans 8:28 replaced the loaded service. The only route back was Service Planner, choose the service, Start service. It opened with slide 1 "Opening" selected, so Send slide would restart the service.
- **Correction:** remember the interrupted service and its index when another source goes live, and offer "Back to <service>, slide 28" in the live bar or sidebar. `loadService` should also restore that index in the same session.
- **Acceptance:** service at slide N, present a verse, one action returns to the service with slide N or N+1 selected and labelled. End-to-end test.

#### UI-003: The live controls move when "Update live" appears
- **Where:** `shell/LiveBar.tsx`. **Severity:** high. **Status:** OPEN
- **Description:** the Update live button is inserted before Previous, so the whole group shifts.
- **Expected:** live controls never change position.
- **Actual:** at 1440 px every button from Previous to Restore moved 79 px right. Black went from x 806-862 to 885-941, and Send slide now covers x 731-860. The old centre of Black (x 834) is therefore Send slide. The button appears after a save, without warning.
- **Correction:** reserve a fixed slot for Update live, or place it where it cannot push the group (inside the status area at the left, or above the bar).
- **Acceptance:** the bounding boxes of Previous, Next, Send slide, Black, Clear, Logo, Restore and End are identical with and without a pending update, at 1100, 1440 and 1920 px.

#### UI-004: "On air" stays red when nothing is being shown
- **Where:** `describe()` in `shell/LiveBar.tsx`, `features/workspace/PreviewStack.tsx`. **Severity:** high. **Status:** OPEN
- **Description:** the design system says the operator must know one thing at a glance: what is on the screen.
- **Expected:** when the audience window is closed during a live session, the main status says so.
- **Actual:** the badge still says "On air" in red with a red bar border. The only sign is at the far right, cut to "The audience window was clos..." at 1440 px and "The audience w..." at 1100 px. No toast was visible in the capture taken about a second after closing.
- **Correction:** when `live && (!output.open || output.health !== 'ok')`, show a warn state such as "Not showing" with "Audience window closed", and put a "Reopen" button in the bar. Apply the same tone to the On air preview frame.
- **Acceptance:** closing the audience window while live changes the main badge text and colour within one second, the message is readable in full at 1100 px, and one click reopens it on the same slide.

#### UI-005: Focus is lost when a dialog closes
- **Where:** `components/ui/overlay.tsx` (`Dialog`, `AlertFrame`), `shell/DialogHost.tsx`. **Severity:** medium. **Status:** OPEN
- **Expected:** focus returns to the control that opened the dialog (WCAG 2.4.3).
- **Actual:** focus was on `body` after closing the song, Bible, presentation, media and announcement pickers, the shortcut list and the unsaved changes dialog. The Bible picker was also checked when opened by keyboard. The keyboard user starts again from the top, and Enter then triggers UI-001.
- **Correction:** record `document.activeElement` when a dialog opens and focus it in `onCloseAutoFocus`, with a fallback such as the page heading if it is gone.
- **Acceptance:** for each dialog, opening with Enter and closing with Esc leaves focus on the opener.

#### UI-006: Placeholder text is shown to the congregation
- **Where:** `addSlide` in `stores/workspace.ts`, `render/SlideView.tsx`. **Severity:** medium. **Status:** OPEN
- **Expected:** untouched placeholders are visible only while editing.
- **Actual:** a new slide contains real text "Title" and "Text". Sending it live put "Title" and "Text" in the audience window.
- **Correction:** create the boxes empty and draw the prompt only in `Canvas.tsx`. The first slide of a new presentation already has an empty body box shown as an outline, so the pattern exists.
- **Acceptance:** an untouched new slide shows prompts in the editor and only its background in the audience window.

#### UI-007: Added items always go to the end of the service
- **Where:** `features/services/ServiceEditor.tsx`, lines 111 and 119. **Severity:** medium. **Status:** OPEN
- **Expected:** a song can be added at the place being worked on.
- **Actual:** in the supplied Sunday template, a song added while "Worship" was expanded landed after "Benediction". Every song must then be dragged up past five or more items. The item menu has only Duplicate and Remove.
- **Correction:** insert after the expanded item when there is one, and add "Add after this" and "Move up / Move down" to the item menu.
- **Acceptance:** with Worship expanded, an added song appears directly below it and is scrolled into view.

#### UI-008: The media position slider does not respond usefully to the keyboard
- **Where:** `Transport` in `shell/LiveBar.tsx` (`step={0.1}`). **Severity:** medium. **Status:** OPEN
- **Expected:** an arrow key moves by a few seconds.
- **Actual:** five presses of the right arrow made no visible change (0:05 before and after). Clicking the slider worked (0:31 at 75%).
- **Correction:** step 5 seconds for arrow keys and 30 for Page Up / Page Down, keeping fine steps for the pointer.
- **Acceptance:** one arrow press changes the displayed time by 5 seconds.

#### UI-009: Present now on an empty new announcement gives a wrong error
- **Where:** `features/announcements/AnnouncementsPage.tsx` (`present`, line 79). **Severity:** medium. **Status:** OPEN
- **Expected:** the button is disabled until there is a title, or the message asks for one.
- **Actual:** New, then Present now, shows "That announcement no longer exists." With a title filled in, it saves and goes live correctly.
- **Correction:** disable Present now and Load slide until the title is filled, as the song editor does for a new song.
- **Acceptance:** no error can be reached from a blank new announcement.

#### UI-010: Cyrillic section headings become lyrics
- **Where:** `SECTION_RE` in `shared/generate.ts`. **Severity:** medium. **Status:** OPEN
- **Expected:** common Mongolian and Russian headings start a section, since the app supports Cyrillic lyrics.
- **Actual:** "1-р бадаг" was kept as the first line of Verse 1 and shown in the audience window. "Припев" was merged into Verse 2. The dialog does preview the result, but its hint lists only English headings.
- **Correction:** accept headings such as "N-р бадаг", "Бадаг N", "Дахилт", "Куплет N", "Припев", "Бридж". Have a native speaker confirm the list.
- **Acceptance:** unit tests for each heading, and none of them appears on a slide.

#### UI-011: "On air" text misses the contrast minimum
- **Where:** `--color-live` as text in `PreviewStack.tsx`. **Severity:** medium. **Status:** OPEN
- **Expected:** at least 4.5:1 for 13 px text (WCAG 1.4.3).
- **Actual:** 4.34:1 for `#e5483b` on `#191c1f`. This was the only enabled text found below 4.5:1. Disabled controls measured 2.5 to 3.3:1, which WCAG exempts.
- **Correction:** use a slightly lighter red for text, or the same filled badge as the live bar.
- **Acceptance:** 4.5:1 or more.

#### UI-012: Toasts cover page controls
- **Where:** `Toaster` in `App.tsx`. **Severity:** low. **Status:** OPEN
- **Note:** the suspected overlap with the transport and live bar was **not reproduced**. Toasts ended 18 px above the bar, both with the transport (bottom 760, bar 778) and without it (808, 826).
- **Actual:** the "Saved" toast covered the "+ Arrangement" button, and in another run a "Delete section" button and part of the lyrics box. The Save button already changes to "Saved".
- **Correction:** drop the toast where the page already confirms the save, or place toasts over an area without controls.
- **Acceptance:** saving a song covers no control at 1100 or 1440 px.

#### UI-013: The info panel does not say which slide it describes
- **Where:** `RunInfo` in `WorkspacePage.tsx`. **Severity:** low. **Status:** OPEN
- **Actual:** with slide 1 on air, the panel shows "Slide 2 of 168" and the notes for Welcome, headed only "Slide". An operator could read the next item's cues as the current ones.
- **Correction:** head the block "Next" or "Selected", matching the preview above it.
- **Acceptance:** the heading always matches the preview label.

#### UI-014: The missing item warning does not say which item
- **Where:** `ServiceEditor.tsx`, line 157. **Severity:** low. **Status:** OPEN
- **Actual:** "1 item in this service can no longer be found" on a 34-item plan; the item was number 33. The row itself is clear and offers Replace. In the workspace, the same item still has an "Edit song" link although the song is gone.
- **Correction:** name the items and make each name scroll to its row. Hide "Edit song" for a deleted song.
- **Acceptance:** one click from the warning reaches the row.

#### UI-015: Long presentation names are cut although there is room
- **Where:** `max-w-md` on the name field in `WorkspacePage.tsx`. **Severity:** low. **Status:** OPEN
- **Actual:** the name stops mid-phrase at 448 px with no ellipsis, at 1920 px as well.
- **Correction:** let the field grow, and add `text-overflow: ellipsis` when not focused, also for song and service titles.
- **Acceptance:** an 85-character name is fully visible at 1920 px and ends with an ellipsis where it is cut.

#### UI-016: The media picker does not focus its search field
- **Where:** `components/pickers.tsx`. **Severity:** low. **Status:** OPEN
- **Actual:** focus starts on Close. The song, presentation, announcement and Bible pickers focus their text field.
- **Correction:** focus "Search media".
- **Acceptance:** typing straight after opening filters the list.

#### UI-017: Wording
- **Severity:** low. **Status:** OPEN
- The page is "Templates" but its button is "New theme", while Service Planner has its own "Templates" tab. Use "Themes" for the page.
- "Open the output to show it again" sits above a button called "Open window". Use the same words.
- Clearing the title of an existing song and leaving asks "Save changes to the new song?".
- "Shows its title , Greet newcomers." has a stray space before the comma.
- Settings > Audience display repeats its own heading directly below.
- **Acceptance:** each text corrected.

#### UI-018: Long announcements shrink without warning
- **Where:** announcement editor. **Severity:** low. **Status:** OPEN
- **Actual:** 625 characters beside a picture were set at 31 px on the 1920x1080 stage. All of it fitted, but it is small for a hall.
- **Correction:** show a hint when the fitted size falls below a chosen minimum, for example 40 px.
- **Acceptance:** the hint appears for this text and not for a two-line announcement.

### Checked and found good

- Black, Clear, Logo and Restore matched between the bar, preview and `live.state`; Clear, Logo and normal slides were also seen in the audience window. Next while covered kept the cover on.
- Typing in a text field did not move the live slides. The Tab order was logical and every stop showed focus.
- Update live corrected an edited song and stayed on the same slide.
- The delete warning listed where a file is used.
- No page scrolled sideways and no control ran past the window edge at the sizes audited.
- The seeded service showed "Starts 02:00 AM" against 10:00 AM items. This came from the reviewer writing a UTC date through the API; services made in the interface were correct, so it is not a finding.

## Round 2

- **Date:** 2026-12-28
- **Build:** commit `3b317ff`, the existing `out/` folder (built 16:43, not rebuilt by the reviewer, unchanged during the audit). `HEAD` moved on while this was written; the only later change under `src/` is one line in `BiblePage.tsx` about focus on first start. That line was not tested.
- **Verdict: PASSED, narrowly, 90/100.** No critical or high finding is open. Two new medium findings are open and should be fixed before release, because the congregation can see both. The score covers one display only: a second display has still not been tested.

### Method

Same method as Round 1, with a new data folder and new content (38 songs to start with, a 30-item, 153-slide service with one deleted song). All 18 findings were retested in the running app against their acceptance criteria. Native file dialogs were replaced by stubs in the main process, so the app's own import, export and backup code ran, but the operating system's dialogs were not seen.

### Score

| Area | Round 1 | Round 2 | Reasons |
|---|---|---|---|
| Visual design | 17 | 18/20 | Names now end with an ellipsis, Settings uses its space, state badges are clear. Pages at 1920 px still leave a lot empty. |
| Usability | 15 | 18/20 | Items land where they are needed, focus returns, small text is flagged. Some outcomes are not announced (UI-023, UI-024). |
| Presentation workflow | 12 | 18/20 | All four high findings are fixed. A double click on a cover button undoes it (UI-020). |
| Functionality | 17 | 18/20 | Import, export, backup, restore, canvas and most menu commands worked, with no console errors. Importing a service duplicates announcements (UI-019). |
| Accessibility | 7 | 9/10 | Focus, contrast and slider keys fixed. No screen reader test yet. |
| Consistency | 8 | 9/10 | Headers and window wording now match. "Templates" and "theme" are still mixed. |
| **Total** | **76** | **90/100** | |

### Round 1 findings, retested

| ID | Status | Evidence |
|---|---|---|
| UI-001 | VERIFIED | On all nine other pages, Enter and F5 left `live.state` unchanged and the button read "Go to slides". It opened the slides without sending; Enter there then sent the visible selection. Esc then Enter in the planner reopened the dialog and did not go live. |
| UI-002 | VERIFIED | Service at slide 17, then a verse, then a song. One click on "Back to ..." returned to slide 18 selected and labelled; Enter sent it. Also works from the menu. |
| UI-003 | VERIFIED | All nine button positions were identical at each of 1100, 1440 and 1920 px across six states: off air, live, black, update pending, window closed, reopened. |
| UI-004 | VERIFIED | "Not showing" in amber within 429 ms. "Open audience window" is readable in full at 1100 px and reopened on the same slide. At 1100 px the badge and button replace the explanatory sentence. |
| UI-005 | VERIFIED | Focus returned to the opener for nine dialogs opened by keyboard, the shortcut list, the unsaved changes dialog and a dialog opened from the menu. |
| UI-006 | VERIFIED | A new slide shows prompts in the editor and grid. The audience window contained no text. |
| UI-007 | VERIFIED | With Worship expanded, two songs landed below it in order. With nothing expanded, a passage went before Closing prayer. "Add after this" and "Move down" worked. |
| UI-008 | VERIFIED | Arrow keys moved 5 s, Page Up and Page Down 30 s, Home and End went to the ends. The live slide did not change. |
| UI-009 | VERIFIED | Present now and Load slide are disabled on a blank announcement, with "Give it a title first". |
| UI-010 | VERIFIED | "1-р бадаг", "Дахилт", "Бадаг 2", "Куплет 3", "Припев", "Припев 2", "[Бридж]" and "Төгсгөл" all became sections. The spelled-out "Хоёрдугаар бадаг" did not. See also UI-022. |
| UI-011 | VERIFIED | "On air" is now a filled badge. No enabled, visible text below 4.5:1 was found on the audited pages. |
| UI-012 | VERIFIED | Saving a song showed no toast at 1100 or 1440 px. |
| UI-013 | VERIFIED | Separate "On air" and "Next" or "Selected" blocks, matching the previews. |
| UI-014 | VERIFIED | "29. Deleted song" is named and one click showed its row. "Edit song" is gone for it in the slides view. |
| UI-015 | VERIFIED | The 85-character name fits at 1920 px and ends with an ellipsis at 1100 and 1440 px. |
| UI-016 | VERIFIED | Typing straight after opening the media picker filtered it to one file. |
| UI-017 | PARTLY | Four of five texts are fixed. The page is still "Templates" with a "New theme" button. A subtitle, "Themes for slides", now explains it. Low. |
| UI-018 | VERIFIED | "The text is very small (31 of 1080 pixels high)" appears for the long text and not for the short one. |

### Regression checks

- **Clicker and keys after clicking a control:** Space, right arrow or Page Down advanced exactly one slide in 13 of 13 cases, including after clicking a song, a switch, a filter, a list and a drag handle. The switch did not change by accident. A keyboard user on a sidebar button did not move the slides with Space.
- **Double click on ordinary buttons:** Create presentation, Make presentation, Back up now and Present now each acted once. "+ Slide" still accepts fast repeats, as intended. Next moved one slide.
- **Sizes:** no control was clipped or unnamed on nine pages at three sizes.

### Newly covered

- **Canvas:** typing on the slide, move, resize with the ratio kept, rotate, undo, redo, nudge, duplicate, delete, shapes and Send to back all changed the saved slide as expected.
- **Themes:** applied to one slide and to all slides. A new theme was created.
- **Arrangements:** created, reordered by keyboard, saved, and offered in the service item.
- **Announcement templates, passage favourites, media collections:** worked, with the notes in UI-021 and UI-023.
- **Menu commands:** about 50 were run, with their effect checked for most. Not run from the menu: Minimise, operator Full screen, Exit, Update live, Open recent and a few that were used from the toolbar instead.
- **Audience full screen:** entered from the menu and left with Esc, on the only display.
- **Export and import:** presentation, service, song and theme made the round trip. A text song with a Cyrillic heading imported. Wrong files gave clear messages. A cancelled dialog did nothing.
- **Backup:** create, check, save a copy, restore from the list and from a file. Restore is refused while live, and a damaged file is refused. A picture added after the backup disappeared on restore and came back from the automatic backup.

### New findings

#### UI-019: Importing a service duplicates announcements that are already there
- **Where:** `src/main/modules/archive.ts`, line 146. **Severity:** medium. **Status:** OPEN
- **Expected:** content already on the computer is reused, as songs are.
- **Actual:** a service with "All active announcements" was exported and imported on the same computer. Songs were reused (39 before and after), but three announcements were added again as active. "Present all active" went from 3 to 6 and the loop showed each twice.
- **Correction:** before saving, reuse an existing announcement with the same title, body and dates, in the way `reuse` works for songs at lines 161 and 162.
- **Acceptance:** importing the same service twice leaves the number of announcements unchanged. An announcement with different text is still added.

#### UI-020: A double click on Black, Clear or Logo undoes itself
- **Where:** `BarButton` and `toggle` in `src/renderer/operator/shell/LiveBar.tsx`. **Severity:** medium. **Status:** OPEN
- **Expected:** a double click covers the screen, as Next already ignores a second press.
- **Actual:** double-clicking each of the three buttons ended with the slide showing again. A volunteer who double-clicks out of habit leaves the slide up during prayer. This was present in Round 1 but not tested.
- **Correction:** ignore the click when `e.detail > 1`, as `Button` now does.
- **Acceptance:** a double click on each button leaves its cover on. A later single click still removes it.

#### UI-021: The favourite star on a passage stays empty
- **Where:** `src/renderer/operator/features/bible/BiblePage.tsx`, line 188. **Severity:** low. **Status:** OPEN
- **Actual:** for a favourite passage the star beside the reference is an outline (`fill="none"`), although its state is set and the Saved list shows a filled star.
- **Correction:** fill the icon when `favourite` is true.
- **Acceptance:** both stars match.

#### UI-022: Cyrillic sections lose their colour
- **Where:** `sectionTone` in `src/renderer/operator/features/workspace/SlideGrid.tsx`. **Severity:** low. **Status:** OPEN
- **Actual:** "Дахилт" and "Припев" are saved as choruses but drawn grey, because the colour is chosen from the English label.
- **Correction:** choose the colour from the section's kind, or reuse the heading rules in `shared/generate.ts`.
- **Acceptance:** verse, chorus and bridge colours are the same in every supported language.

#### UI-023: Some results are not announced
- **Where:** `BackupSettings.tsx`, `AnnouncementsPage.tsx`. **Severity:** low. **Status:** OPEN
- **Actual:** after a restore the app returns to Home with no message. "Saved as a template" does not say that templates are behind the "All announcements" filter. After "Use this template" the list still shows only templates, so the new announcement is not in it.
- **Correction:** show "Backup restored" after the reload, name the Templates filter in the message, and switch the filter to "All announcements" after using a template.
- **Acceptance:** each action ends with a visible result.

#### UI-024: Small text errors
- **Where:** as listed. **Severity:** low. **Status:** OPEN
- The guide says "Settings > Live control", but the page is "Live behaviour" (`docs/OPERATOR_GUIDE.md`, line 16, and the bundled guide built from it).
- One psalm is titled "Psalms 23:1-3" on slides and in the plan. "Psalm 23:1-3" is usual (`formatReference` in `src/shared/generate.ts`).
- **Acceptance:** both corrected.

### Still not assessed

- A second display, including moving, unplugging and reconnecting the projector. This is the largest remaining gap for a live service.
- The operating system's own file dialogs, and importing a real PowerPoint file or Bible translation.
- A real screen reader, a real clicker, Windows display scaling, macOS and Linux.
- Video smoothness, sound and transitions.
- The installer. Only the unpackaged build was run.

## Architect's note after round 2

UI-019 to UI-024 were fixed in `464aa44`. The judge has not re-examined them, so the score stays 90.
