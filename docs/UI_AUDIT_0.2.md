# UI audit, version 0.2

Independent review by Agent 03 (UI Judge). The reviewer did not build the app and changed no app code. The 0.1 audit is in `UI_AUDIT_REPORT.md`.

## Round 1

- **Date:** 2026-12-30
- **Build:** commit `6737098` on `next`, existing `out/` folder (built 08:05, not rebuilt by the reviewer, unchanged during the audit).
- **Verdict: NOT PASSED, 86/100.** One high finding is open (UI-101). Pass needs 90 or more and no open critical or high finding.

### Method

- The built app was driven with Playwright `_electron` on a throwaway data folder. The library was a copy of a real one with 1,567 songs, plus generated audio, a video, photos, a two-language song and a six-item service, all seeded through the app's own IPC API.
- Messages, countdown, music picker, song editor and Bible page were operated by mouse and keyboard. Many overlay and theme combinations were started through the API and then looked at.
- Behaviour was checked against `live.state` and `music.state`, not only the picture.
- Nine pages in Mongolian at 1100x700, 1440x900 and 1920x1080, with a DOM check for clipping, controls past the window edge, unnamed controls, computed contrast, target size and leftover English. All ten menus and all seven settings pages in Mongolian. Screenshots of the new features were looked at; for pages at sizes that showed nothing in the DOM check, a sample was.
- Audience window: song, long-line song and Bible in two languages, on nine themes and one photo theme. Full countdown on nine themes. Bar, ticker and corner countdown over dark and light slides, and with black, logo and clear.

### Not assessed

- **A second display or projector.** Only one display was connected. This is still the largest gap.
- **Sound.** Fades and ducking were checked through state and words, not heard. Repeat modes and the end of a queue were not exercised.
- **Overlays over a photo.** They were seen in the operator's preview only, not in the audience window.
- A real screen reader, a real clicker, Windows display scaling, high contrast mode, macOS and Linux.
- First start on a computer set to Mongolian, the system's own dialogs and window titles, and the Mongolian user guide.
- An imported Mongolian Bible. Two-language Bible slides were tested with KJV and WEB only.
- Pasting a translation, importing songs, collections in the music picker, and resuming timers after a crash.
- 0.1 findings other than those listed under "Regressions".

### Score

| Area | Score | Reasons |
|---|---|---|
| Visual design | 18/20 | The strip is calm and the overlays are clear on light and dark. Long first-language lines become a small, narrow column (UI-104). |
| Usability | 17/20 | Panels are short, prefilled and plainly worded. A moving message can end before it has been read (UI-103), and one choice on the Bible page changes planned services (UI-105). |
| Presentation workflow | 16/20 | Live buttons never move, previews match the audience, and messages and music behave as documented. But a second Enter in a message or countdown puts a slide on air (UI-101), and an open panel stops the clicker (UI-102). |
| Functionality | 18/20 | Everything tried worked, with no console errors apart from the file removed on purpose. Bad readings and unplayable music are explained. |
| Accessibility | 8/10 | No unnamed controls and no contrast failure found. Focus is lost after two strip actions (UI-106), and timer state is missing from accessible names (UI-109). |
| Consistency | 9/10 | New parts use the same components. A few words carry two meanings (UI-108, UI-114). |
| **Total** | **86/100** | |

### Summary

| ID | Severity | Where | Problem | Status |
|---|---|---|---|---|
| UI-101 | **High** | Message and countdown panels | A second Enter sends the selected slide, or goes live | OPEN |
| UI-102 | Medium | All tool panels | Clicker and B do nothing while a panel is open | OPEN |
| UI-103 | Medium | Moving message | Time limit ends before a long text has been shown | OPEN |
| UI-104 | Medium | Two-language songs | Long first-language lines shrink to a narrow column, smaller than the translation on one theme | OPEN |
| UI-105 | Medium | Bible page | Choosing a second translation changes planned services without saying so | OPEN |
| UI-106 | Medium | Tool strip, keyboard | Focus lost after Clear and Close the music; the next Enter sends a slide | OPEN |
| UI-107 | Low | Full countdown while live | Screen is "covered" but Restore is disabled and Next shows nothing | OPEN |
| UI-108 | Low | Message Clear button | Same word as Clear text, and 36 px high | OPEN |
| UI-109 | Low | Timer buttons | Accessible name says "running" when paused or over time | OPEN |
| UI-110 | Low | Music in the strip | No sign that it is music below 1400 px; two volume sliders stacked | OPEN |
| UI-111 | Low | Song editor at 1100 px | Two-language boxes cut lines at about 24 characters | OPEN |
| UI-112 | Low | Two-language slides | Text of 35 to 37 px gives no small-text advice | OPEN |
| UI-113 | Low | Media library | File type read out in English | OPEN |
| UI-114 | Low | Mongolian wording | Repeated and doubtful words (opinion) | OPEN |
| UI-115 | Low | Countdown until a time | "25:00" is refused without a reason | OPEN |

### Findings

#### UI-101: A second Enter in the message or countdown panel puts a slide on air
- **Page:** workspace, tool strip. **Severity:** high. **Status:** OPEN
- **Description:** Enter shows the message, the panel closes and focus returns to the Message button. If that button was last used with the mouse, `handleKeyFirst` treats the next Enter as "Go live or send the selected slide". The focus ring is on Message, so nothing warns the operator.
- **Expected:** Enter in a message can never change the slide.
- **Actual:**
  - Off air, Message clicked, text typed, Enter twice: the app went live. This happened with gaps of 80, 150, 300 and 800 ms (4 of 4).
  - Live on slide 1 with slide 4 selected: the second Enter sent slide 4.
  - Countdown, Enter twice in a text field: the app went live and the countdown that had just started was gone.
  - The same happened through Ctrl+Shift+M once the button had been clicked earlier. With a mouse click never used on it, the route was not tested.
- **Correction:** in `lib/keyboard.ts`, do not run `goLive` from Enter when the target is a control with focus. Space, arrows and Page keys can keep today's behaviour. In addition, ignore Enter for about a second after a tool panel is submitted (`MessageTool.tsx`, `CountdownTool.tsx`, `SermonTool.tsx`).
- **Acceptance:** opened by mouse and by shortcut, Enter twice at 80 to 800 ms in the message, countdown and sermon panels leaves `live` and `index` unchanged, on and off air. End-to-end test.

#### UI-102: The clicker and Black do nothing while a tool panel is open
- **Page:** all four tool panels. **Severity:** medium. **Status:** OPEN
- **Description:** `overlayOpen()` blocks live keys for any `role=dialog`, which includes these small, non-modal panels. In 0.1 few panels were opened during a service. These are made for it.
- **Expected:** the speaker's clicker works while the operator checks a timer or writes a message.
- **Actual:** with the music, sermon or countdown panel open, Page Down did not move the slide and B did not black the screen. Page Down was also dead with the message panel open. Nothing says why.
- **Correction:** in `lib/keyboard.ts`, leave popovers of the tool strip out of `overlayOpen()`. Let Page Down and Page Up through even from a text field, and the other live keys when focus is not in a field, slider or button that uses them. Update `KEYBOARD_SHORTCUTS.md`.
- **Acceptance:** with each panel open, Page Down moves one slide. Typing "b" in the message text still types a letter. Real dialogs still block.

#### UI-103: A moving message can end before it has been shown
- **Page:** message panel, audience window. **Severity:** medium. **Status:** OPEN
- **Description:** the ticker moves at 180 stage pixels a second, whatever the time limit. The panel itself offers "Let it move" for long texts and leaves the default limit at 30 s.
- **Expected:** a message with a limit is shown in full at least once.
- **Actual:** 219 characters at 30 s: the message disappeared with 28% of the text never on the screen. 47 characters at 10 s: the last word had only just come in at the right edge when it went. The panel allows 300 characters.
- **Correction:** for `ticker`, treat the limit as a minimum and finish the current pass, or offer "Once / Twice / Until cleared" instead of seconds. Places: `MessageTool.tsx`, `render/Overlays.tsx`, and the message timer in the main process.
- **Acceptance:** 47, 134 and 300 characters with the shortest choice all leave the left edge completely before the message ends.

#### UI-104: Long lines in the first language become a small narrow column
- **Page:** audience window, two-language songs. **Severity:** medium. **Status:** OPEN
- **Description:** `songSlides` breaks long lines for the theme's full text size. The two-language layout then gives the first language 56% of the height, so the extra lines are shrunk to fit but keep their early breaks.
- **Expected:** the first language is clearly the larger one and uses the width.
- **Actual:** two Mongolian lines of 35 and 66 characters were set on six lines.

| Theme | First language | Second language | Width used by the first |
|---|---|---|---|
| Still Waters (song default) | 58 px (63%) | 57 px | 438 of 1093 |
| Evergreen | 55 px (64%) | 53 px | 376 of 1040 |
| First Light | 57 px (64%) | 55 px | 388 of 1067 |
| Frequency | 63 px (57%) | **68 px** | 426 of 1133 |

  Widths are measured in the 1280x720 window. Lines of up to about 28 characters look good on all nine themes.
- **Correction:** in `shared/generate.ts`, when `two` is set, do not pre-split lines for the full size. Let them wrap in the box, or split for the size that will fit. Keep the second language at no more than about 0.7 of the first after shrinking.
- **Acceptance:** for this text the first language is larger than the second on all nine themes, and at least 65 px on Still Waters.

#### UI-105: Choosing a second translation silently changes planned services
- **Page:** Bible. **Severity:** medium. **Status:** OPEN
- **Expected:** a choice made for one reading affects that reading, or the page says that it is for everything. The other options beside it work like that, with "Use every time".
- **Actual:** selecting World English Bible on the Bible page changed the reading in the saved service from 2 slides to 3, now in two languages. No text said so. `BiblePage.tsx` saves this one option at once, on purpose.
- **Correction:** treat it like the other options (`custom` plus "Use every time"), or add a hint under the field: "Used for every reading, also in services".
- **Acceptance:** after picking a second translation for one passage, the service is unchanged, or the hint is visible beside the field.

#### UI-106: Focus is lost after Clear and Close the music
- **Page:** tool strip, keyboard use. **Severity:** medium. **Status:** OPEN
- **Expected:** focus moves to the Message or Background music button (WCAG 2.4.3).
- **Actual:** after pressing Enter on the message's Clear button, or on Close the music, focus was on `body`. A second Enter after Clear sent the next slide (4 to 5). After choosing music from the empty strip, focus went to the page instead of the player.
- **Correction:** in `MessageTool.tsx` and `MusicTool.tsx`, move focus to the tool's own button when the control in use disappears.
- **Acceptance:** after each of the three actions `document.activeElement` is in the same tool, and a second Enter does not change `live.state`.

#### UI-107: A full countdown during a live service has no Restore
- **Page:** live bar. **Severity:** low. **Status:** OPEN
- **Actual:** with a finished full countdown over live slides, the bar is amber like Black, but Restore is disabled. Next moved the slide underneath and left the countdown up. Send slide or Stop in the panel does end it.
- **Correction:** in `LiveBar.tsx`, enable Restore when `countdown.mode` is `full` and slides are live, and let it stop the countdown.
- **Acceptance:** Restore or R shows the live slide again.

#### UI-108: Two buttons called "Clear"
- **Page:** tool strip. **Severity:** low. **Status:** OPEN
- **Actual:** while a message is up, "Clear" ("Арилгах") appears in the strip and again in the live bar, where it removes the slide's text. The strip button is 36 px high; `DESIGN_SYSTEM.md` asks for 44 in the live bar.
- **Correction:** in `MessageTool.tsx`, label it "Clear message" or "Take down", and use `h-11`.
- **Acceptance:** the two visible labels differ in both languages; height is at least 44 px at 1100 px without clipping.

#### UI-109: Timer names do not give the state
- **Page:** tool strip. **Severity:** low. **Status:** OPEN
- **Actual:** the sermon button's name was "Sermon timer, running" while it showed "Over time +00:01", and also while it showed "Paused".
- **Correction:** build the `aria-label` in `SermonTool.tsx` and `CountdownTool.tsx` from the visible state and time. Announce "Nearly over" and "Over time" once in a polite live region.
- **Acceptance:** the name contains the visible words in the normal, warning, over and paused states.

#### UI-110: The music player is not marked as music below 1400 px
- **Page:** tool strip at 1100x700. **Severity:** low. **Status:** OPEN
- **Actual:** the note icon is hidden, so only a pause button, a track name and a speaker remain. With a video on air, the clip's volume slider sits directly above the music's, both with a speaker icon.
- **Correction:** in `MusicTool.tsx`, keep the note icon at every width, and use it instead of the speaker beside the volume slider.
- **Acceptance:** at 1100 px a note icon is visible with music loaded, playing or paused.

#### UI-111: Two-language editing is cramped at 1100 px
- **Page:** song editor. **Severity:** low. **Status:** OPEN
- **Actual:** each box is 219 px wide and does not wrap, so 3 of the 4 lines over about 24 characters were cut and need sideways scrolling. At 1440 px ordinary lines fit. The boxes have no visible heading.
- **Correction:** in `SectionCard.tsx`, place the boxes one above the other when the column is narrower than about 560 px, and add small "First language" and "Second language" headings.
- **Acceptance:** at 1100 px a 38-character line is readable without scrolling.

#### UI-112: Small second-language text gives no advice
- **Page:** songs. **Severity:** low. **Status:** OPEN
- **Actual:** the second language is 36 px on Margin Notes, 37 on Notice Board and 35 on Doors at Seven. The app's own limit for "very small text" is 40, but no advice appeared on the two themes checked (Margin Notes and Doors at Seven), because `shrink.tsx` looks only at text that was shrunk.
- **Correction:** raise the floor in `twoLanguageParts` from 24 to 40 px, or have `ShrinkWatch` check the set size too.
- **Acceptance:** no built-in theme sets the second language below 40 px, or the advice appears.

#### UI-113: File type in English for screen readers
- **Page:** media library in Mongolian. **Severity:** low. **Status:** OPEN
- **Actual:** cards are named "..., audio", "..., image" and "..., video" (`MediaPage.tsx`, line 116).
- **Correction:** use the translated type names.
- **Acceptance:** no English in the names of the cards. This was the only English interface text found, apart from "CCLI", "bpm", product and key names.

#### UI-114: Mongolian wording to review
- **Severity:** low, **opinion for a native speaker**. **Status:** OPEN
- **Seen by the congregation:** the default words above the countdown, "Цуглаан эхлэхэд", read like an unfinished sentence. Consider "Цуглаан эхлэхэд үлдсэн хугацаа".
- "Дэлгэцэнд гаргах" is used for Go live, Present now and the settings page Live behaviour. "Буцаах" is used for Undo and for Restore on the live bar.
- "Тогтмол" (constant) for a message that stands still: "Хөдөлгөөнгүй"?
- "Дөхсөн" for Nearly over: "Дуусах дөхсөн"?
- "Тоолуур" also means a meter. "Эшлэл" or "Ишлэл" for a Bible verse?
- **Acceptance:** a Mongolian speaker has confirmed or changed each item.

#### UI-115: An impossible time is refused without a reason
- **Page:** countdown panel, "Until a time". **Severity:** low. **Status:** OPEN
- **Actual:** "25:00" disables Show countdown with no message. A time that has passed, and a wrong length, are explained well.
- **Correction:** in `CountdownTool.tsx`, add "Write a time such as 10:00." when the text is not a time.
- **Acceptance:** the message appears for "25:00" and "abc".

### Checked and found good

- **Live buttons:** the eight buttons checked, Previous to End, had the same positions idle and with message, both timers and music running (1100 px), and with the audience window closed (1440 px).
- **Space at 1100x700:** the slide area is 446 px high, 398 with a clip on air.
- **Mongolian:** no control past the window edge and no clipped interface text at the three sizes. Only song, file and ready-made texts end with an ellipsis. Switching language kept an unsaved song edit.
- **Audience and preview matched** for bar, ticker, corner and full countdown, words at zero, black, logo and clear. Black hides everything. The corner countdown moves down for a message at the top.
- **Readings:** "John 3:36-4:3" typed, and Shift-click into the next chapter. Too long a reading and a missing verse are explained.
- **Service items** showed that music starts or stops, and both happened on air.
- **Contrast:** no visible, enabled interface text below 4.5:1 in the checks made.

### Regressions

None found in what was retested. Enter off air on Songs did nothing (UI-001). Buttons stayed in place (UI-003). A closed audience window keeps the layout (UI-004). A double click on Black, Clear and Logo keeps the cover (UI-020). The favourite star fills (UI-021). Cyrillic section colours are right (UI-022). UI-101 brings back the kind of accident UI-001 was about, by a new route.

## Round 2

- **Date:** 2026-12-30
- **Build:** the packaged app `win-unpacked/Graceland.exe`, version 0.2.0, supplied as commit `c437875`. The reviewer did not build it and did not verify the commit independently.
- **Verdict: PASSED, 91/100.** No critical, high or medium finding is open. Five low ones are.

### Method

Same method as Round 1, with a new data folder and a small library made for the test (three songs, one service, three photos, one video, three audio files). Every finding was run again against its acceptance criteria. The builder's rulings on UI-102, UI-103 and UI-114 were used where they differ from the Round 1 text.

### Score

| Area | Round 1 | Round 2 | Reasons |
|---|---|---|---|
| Visual design | 18 | 19/20 | Long two-language lines now use the width and keep a clear order of size. |
| Usability | 17 | 18/20 | Clear labels, explained times, and choices that stay with one reading. A moving message starts again just before it goes (UI-116). |
| Presentation workflow | 16 | 18/20 | No accidental send in any case tried, and the clicker works with panels open. The protection also drops some intended sends (UI-117). |
| Functionality | 18 | 18/20 | Repeat modes, end of queue, collections and pasting a translation all worked. No console errors. |
| Accessibility | 8 | 9/10 | Focus stays with the tool, and timer names give state and time. No screen reader test yet. |
| Consistency | 9 | 9/10 | "Clear" is no longer used twice. Some Mongolian wording is still open. |
| **Total** | **86** | **91/100** | |

### Round 1 findings, retested

| ID | Status | Evidence |
|---|---|---|
| UI-101 | VERIFIED | 44 double Enters in the message, countdown and sermon panels, on and off air, 80 to 1500 ms apart: `live` and `index` never changed, and what was started stayed up. From 800 ms the second Enter opens the panel again, as the focus ring suggests. |
| UI-102 | VERIFIED | Page Down moved one slide with each of the four panels open, also from their fields. "b" typed a letter in the message field and did nothing in the sermon length field. From a button it blacked the screen. |
| UI-103 | VERIFIED | With the 10 s choice, ordinary Mongolian texts of 47, 134 and 300 characters get 22.8, 45.3 and 88.2 s, for passes of 20.1, 35.6 and 66.3 s. The 47-character one was watched to its end. The others compare the engine's time with the animation's length. See UI-116. |
| UI-104 | VERIFIED | The same long text is 78 / 48 px on Still Waters, using 98% of the width. The first language is the larger on all nine themes (71 / 44 px on Frequency). |
| UI-105 | VERIFIED | The service kept 2 slides after a second translation was picked on the Bible page. "Use every time" and "Reset" are offered. |
| UI-106 | VERIFIED | After Take down, Close the music and choosing music, focus was on the same tool. A second Enter left `live.state` unchanged. |
| UI-107 | VERIFIED | Restore is enabled over a full countdown. The button and R both removed it and kept the slide. |
| UI-108 | VERIFIED | "Take down" / "Хураах", 44 px high, not clipped at 1100 px. |
| UI-109 | VERIFIED | Names read "Sermon timer: Nearly over 00:01", "Over time +00:01" and "Paused +00:01". The two warnings appear in a status region. |
| UI-110 | VERIFIED | The note icon shows beside the track and beside the volume at 1100 px. |
| UI-111 | VERIFIED | At 1100 px the boxes are one above the other, 444 px wide, with headings. The 41-character first line fits. |
| UI-112 | **PARTLY** | At least 40 px on all nine themes with ordinary lines. On Doors at Seven the long text is still 39 / 35 px, with no advice on the Songs page. Low. |
| UI-113 | VERIFIED | Cards are named "..., Аудио", "..., Зураг" and "..., Видео". |
| UI-114 | **PARTLY** | Сэргээх, Хөдөлгөөнгүй, Дуусах дөхсөн and Цуглаан эхлэх хүртэл are in place, and the settings page has its own name. The rest waits for the owner. One addition: the button now says "Хураах", but the message still says "арилгах хүртэл". English has the same mismatch ("until cleared"). |
| UI-115 | VERIFIED | "25:00", "abc" and "12:60" show "Write a time such as 10:00." A bare "9" becomes 9:00. |

UI-112 correction: in `components/shrink.tsx`, also count two-language text whose set size is below 40 px, because `fitLines` now lowers the set size and `data-shrink` no longer appears.

### Also verified

- **Double click on "End live session":** 12 of 12 ended without sending anything, at three sizes, in both languages, with 60 and 300 ms between clicks. In 8 of them a slide lay under the pointer. A double click on Cancel left the live slide alone.
- **Second translation per service item:** offered in the item and in the passage picker. Setting it on one item changed that reading from 2 slides to 3.
- **The 700 ms protection, measured from key or button press to the engine's new state:**

| Action right after, or while, a panel closes | Result |
|---|---|
| Page Down, Page Up, B, C, L | 1 ms |
| Mouse on Next, Previous, Black, Restore with the panel still open | 2 to 3 ms |
| Mouse on Go live with the panel still open | 3 ms |
| Enter 0 or 400 ms after a slide was clicked | ignored; works at 750 ms |
| F5 0 or 300 ms after Esc | ignored; works at 750 ms |

  Next, previous and the covers are never delayed, and neither is the red button. Keyboard and double-click sending can feel unresponsive (UI-117).
- **Regressions:** none found. All live buttons kept their positions with message, timers and music running, at three sizes in both languages. Eight pages per size had no clipped interface text, no control past the edge, no contrast failure and no unnamed control. A normal double click on a slide still sends it.
- **Newly covered:** repeat one, repeat all and play once at the end of the queue; Play after the end starts at the first track; a collection in the music picker; pasting a translation; a message and corner countdown over a photo in the audience window, both easy to read.

### New findings

#### UI-116: A moving message starts again just before it disappears
- **Where:** `tickerPassSec` in `src/shared/live.ts`, `render/Overlays.tsx`. **Severity:** low. **Status:** OPEN
- **Expected:** a timed message ends when a pass ends.
- **Actual:** the time is an estimate. The 47-character message came in a second time and vanished half way after 2.7 s. At 300 characters the extra time is 22 s. For wide text the estimate is too short: 100 Korean characters end 2.5 s before the pass is over (all of it has been on screen by then), and 300 Cyrillic capitals end 12 s early, so the last few letters never appear.
- **Correction:** let the audience window report the measured pass length and have the engine end the message at the first pass that finishes after the chosen time. Keep the estimate as a fallback when no window answers. Smaller option: run the animation a whole number of times and raise the factor from 0.75 to about 1.0.
- **Acceptance:** 47 and 300 Mongolian characters, 100 Korean characters and 300 capitals all leave the left edge, and no second pass is broken off.

#### UI-117: An intended send right after a panel closes is dropped
- **Where:** `src/renderer/operator/lib/overlays.ts` (`settling`, `doubleClicked`), `lib/keyboard.ts`. **Severity:** low. **Status:** OPEN
- **Expected:** a new, deliberate action on a slide works at once.
- **Actual:** with a tool panel open, a double click on a slide only selected it and closed the panel. The same double click 250 ms after Esc did nothing visible on the screen either. Enter within 700 ms of clicking a slide, and F5 within 700 ms of Esc, were ignored without a sign.
- **Correction:** end the protection as soon as a pointer goes down outside any panel or dialog, unless it is the second half of a double click that began inside one. Set `closedAt` back to `-Infinity` there, and do not call `noteClosed` for a panel closed by that same press. Leave F5 out of the protection, since no panel uses it.
- **Acceptance:** with a panel open, a double click on a slide sends it once, and a click followed by Enter after 200 ms sends it. All UI-101 and End cases above still pass.

#### UI-118: The plan does not show that a reading has two translations
- **Where:** `features/services/ServiceEditor.tsx`, `features/services/refs.ts` (`nameOf`). **Severity:** low. **Status:** OPEN
- **Actual:** with World English Bible as second translation, the row still says only "Bible: King James Version (1769)". The item must be opened to see it.
- **Correction:** add the second translation to the line, for example "Bible: KJV / WEB".
- **Acceptance:** a closed row tells a one-language reading from a two-language one.

### Still not assessed

- A second display or projector. This remains the largest gap for a live service.
- Audible sound: fades and ducking were checked by state only.
- A real screen reader, a real clicker, Windows display scaling, macOS and Linux.
- First start on a Mongolian system, the system's own dialogs, the Mongolian guide and the installer.
- An imported Mongolian Bible, and timers after a crash.
