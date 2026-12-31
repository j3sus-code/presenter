# UI audit, version 0.3

Independent review by Agent 03 (UI Judge). The reviewer did not build the app and changed no app code. Earlier audits: `UI_AUDIT_REPORT.md` (0.1) and `UI_AUDIT_0.2.md`.

## Round 1

- **Date:** 2026-12-30
- **Build:** the packaged `Graceland.exe`, version 0.3.0, supplied as commit `705c60b`. The reviewer did not verify the commit independently.
- **Verdict: NOT PASSED, 86/100.** One high finding is open (UI-201). Pass needs 90 or more and no open critical or high finding.

### Method

- The packaged app was driven with Playwright on throwaway data folders with a small made-up library.
- **Phone pages:** opened from the running app in Playwright Chromium with touch emulation at 360x740, 430x930, 740x360 and 1024x768. Taps and drags were real touch events; results were read from `live.state`. The remote was seen in both languages, the speaker view mostly in Mongolian.
- **Lower third:** 1920x1080 and 1280x720 over a busy photo, both backgrounds, with ordinary, long two-language and Bible text.
- **Shared library:** two data folders used one after the other with one shared folder: start, join, pause while live, folder taken away, a conflict, and 25 songs deleted on one computer.
- **Import:** `three-pages.pdf`, `encrypted.pdf` and `rich.pptx` (editable only).
- During the page tests the server was held on this computer's own address, so real Wi-Fi was not used. During the shared library tests it was open on the network by the reviewer's mistake, and Windows then added two inbound block rules for this copy of the app.

### Not assessed

- Real phones and tablets, real Wi-Fi, scanning the QR codes with a camera, iPhone Safari, screen dimming, and vibration.
- OBS itself. The page was judged in Chromium.
- **"Exact pictures" for PowerPoint**, by instruction. Editable slides could therefore not be compared with exact ones; they were compared with the file's contents only.
- Real network drives, Google Drive, OneDrive and USB sticks; two computers running at the same moment; a large library; "Delete here too".
- A second display, sound, a real screen reader, macOS and Linux, Windows display scaling.

### Score

| Area | Score | Reasons |
|---|---|---|
| Visual design | 18/20 | The phone remote is calm and clear, with a very large Next. The speaker view leaves half a phone empty while its words are small (UI-204), and Scripture is tiny in the livestream (UI-205). |
| Usability | 17/20 | Pairing, sharing and import are explained in plain words in both languages. Nothing helps when Windows blocks the phones (UI-206). |
| Presentation workflow | 16/20 | Scrolling never sent a slide, and losing the connection is handled very well. But the phone can say "On air" when nothing is shown (UI-201), and double taps misfire (UI-202, UI-203). |
| Functionality | 17/20 | Everything asked for works, with no console errors in the app. Moving messages now leave an empty bar (UI-207), and a vanished folder can be recreated empty (UI-208). |
| Accessibility | 9/10 | Buttons on the phone pages are at least 48 px, states are in words, and no contrast failure was found on the settings pages. |
| Consistency | 9/10 | Same words and colours on computer and phone, except for UI-201. |
| **Total** | **86/100** | |

### Summary

| ID | Severity | Where | Problem | Status |
|---|---|---|---|---|
| UI-201 | **High** | Phone remote, speaker view | Says "On air" when the audience sees a countdown, or nothing | OPEN |
| UI-202 | Medium | Phone remote | A double tap on Next skips a slide | OPEN |
| UI-203 | Medium | Phone remote | A double tap on Black shows the slide again | OPEN |
| UI-204 | Medium | Speaker view | Words too small to read from 2 m, with room to spare | OPEN |
| UI-205 | Medium | Lower third | Bible text shrinks to 23 of 1080 px | OPEN |
| UI-206 | Medium | Phones and livestream | No help when Windows blocks the connection | OPEN |
| UI-207 | Medium | Moving message, audience | An empty black bar stays for up to 48 s | OPEN |
| UI-208 | Low | Shared library | A folder that vanishes during a sync is recreated empty | OPEN |
| UI-209 | Low | Import result | The list mixes losses, advice and a hidden slide | OPEN |
| UI-210 | Low | Phone remote | PDF slides are only "Slide 1", "Slide 2" | OPEN |
| UI-211 | Low | Phone remote | A removed phone is not told why it stopped | OPEN |

### Findings

#### UI-201: The phone says "On air" when the audience does not see the slide
- **Page:** `/remote`, `/speaker`. **Severity:** high, as UI-004 was on the computer. **Status:** OPEN
- **Expected:** the phone's main state says what the audience sees, as the computer does.
- **Actual:** with a full-screen countdown over live slides, the badge stayed red "On air" and Restore was disabled. Only a small line said "Countdown on the screen". With the audience window closed, the phone still said "On air" with no other sign. The speaker view did not show "Hidden from the congregation right now" in either case.
- **Correction:** in `shared/network.ts` and `main/modules/network/views.ts`, send what the audience really gets, for example `showing: 'slide' | 'countdown' | 'black' | 'logo' | 'clear' | 'nothing'`. In `network/remote.tsx`, show "Countdown" and "Not showing" in amber, with a line saying that the words are hidden, and let Restore end a full countdown as on the computer. Use the same value for the line in `speaker.tsx`.
- **Acceptance:** in both cases the badge changes in words and colour within 1 s on the remote, and the speaker view shows its hidden line. Restore on the phone brings the slide back from a full countdown.

#### UI-202: A double tap on Next skips a slide
- **Page:** `/remote`. **Severity:** medium. **Status:** OPEN
- **Expected:** a nervous double tap moves one slide.
- **Actual:** two taps 200 or 300 ms apart moved two slides (1 to 3). At 100 ms the engine's guard of 150 ms caught the second. On the computer, a double click on Next at 220 ms also moved two. In the slide list, two taps on the same spot 500 ms apart also sent the slide, because "Show" appears under the finger; at 300 ms they did not.
- **Correction:** in `remote.tsx`, ignore a second tap on Next or Previous within 400 ms of the last accepted one, and raise `GUARD_MS` from 450 to 700. On the computer, ignore Next and Previous clicks with `e.detail > 1` in `LiveBar.tsx`, as Black already does.
- **Acceptance:** double taps at 100, 200 and 300 ms move one slide; single taps 500 ms apart move one each.

#### UI-203: A double tap on Black shows the slide again
- **Page:** `/remote`. **Severity:** medium, the same fault as UI-020 on the computer. **Status:** OPEN
- **Actual:** two taps 100 or 250 ms apart left the slide showing. Clear and Logo use the same code.
- **Correction:** in `remote.tsx`, ignore a second tap on the same cover button within 700 ms, or let the cover buttons only cover and leave uncovering to Restore.
- **Acceptance:** a double tap at 100, 250 and 500 ms leaves each cover on.

#### UI-204: The speaker view is too small to read from 2 metres
- **Page:** `/speaker`. **Severity:** medium. **Status:** OPEN
- **Description:** a letter is comfortable to read from about 16 minutes of arc. At 2 m that is a capital about 9 mm high. The table assumes a 10-inch tablet (0.20 mm per CSS pixel) and a common phone (0.19 mm).

| | Tablet 1024x768 | Phone 360x740 |
|---|---|---|
| Sermon timer | 146 px, 35' | 68 px, 16' |
| Words on air | 42 to 49 px, 10' to 12' | 23 px, 5' |
| Next words | 27 to 32 px, 7' to 8' | 15 px, 3' |

- **Actual:** the timer is good and the page is calm. The words are not readable from 2 m on a phone and hard on a tablet, yet about half of the upright phone was empty with a three-line verse. `useFit` only makes words smaller, never larger. On a song's first slide the small heading is the author, not "Verse 1".
- **Correction:** in `speaker.tsx`, let `useFit` start at about 2.4 and go down until both texts fit. Limit "Next" to about 0.65 of the current words. In `views.ts`, do not send a song's credit line as `reference`.
- **Acceptance:** a three-line verse is at least 66 px on a 1024x768 tablet without notes, and at least 34 px on a 360x740 phone. Long text still fits or scrolls.

#### UI-205: Bible text is tiny in the livestream
- **Page:** `/lower-third`. **Severity:** medium. **Status:** OPEN
- **Expected:** words can be read on a phone that is watching the stream.
- **Actual:** an ordinary KJV slide (two verses, default settings) was set at 23 px of 1080 with the dark bar and 25 px without, smaller than its own reference (24 px) in the first case. At 1280x720 that is about 15 px. Songs were good: 52 / 35 px, and 42 / 35 px with long lines.
- **Correction:** in `network/LowerThirdView.tsx`, allow up to four lines before shrinking below about 0.7 of the chosen size, and never go below 36 px. For longer text, show the part that fits and end it with "…", or let the operator choose fewer verses per slide for the stream.
- **Acceptance:** this passage is at least 36 px and stays within the lower third. Songs look as they do now.

#### UI-206: No help when Windows blocks the phones
- **Page:** Settings > Phones and livestream. **Severity:** medium. **Status:** OPEN
- **Description:** Windows asks once. If the question is dismissed, or answered with the wrong network type, it blocks Graceland from then on.
- **Actual:** after the server had run on the network during this audit, Windows held inbound **block** rules for this copy of the app. The page showed "On" and two QR codes, with no hint. Advice about the Windows question is shown only before turning on. Afterwards the only help is another address to try, and in this case that was probably a virtual adapter's (172.18.240.1).
- **Correction:** in `NetworkSettings.tsx`, while no phone has ever connected, show "The phone cannot open the page?" with short steps: same Wi-Fi, no guest network, and how to allow Graceland in Windows Firewall, with a button that opens that Windows page. Do not change the firewall from the app. Leave virtual adapters (such as Hyper-V and WSL) out of `addresses`.
- **Acceptance:** the help is visible under the QR codes until a phone connects, in both languages.

#### UI-207: An empty bar stays after a moving message
- **Page:** audience window. **Severity:** medium. It comes from the fix of UI-116. **Status:** OPEN
- **Expected:** the bar goes when the words have gone.
- **Actual:** with the 10 s choice, the words of a 47-character message were gone after 20.2 s and the black bar stayed until 26.9 s, over the bottom of the slide. By the measured pass length, 134 characters leave it empty for 21 s and 300 characters for 48 s. The operator's strip counts down as if it were still being read.
- **Correction:** in `render/Overlays.tsx`, hide the whole bar when the last pass ends (`onAnimationEnd`). Better, let the audience window tell the engine, which then clears the message; the time in the strip is then right as well.
- **Acceptance:** for 8, 47, 134 and 300 characters the bar disappears within 0.5 s of the last letter.

#### UI-208: A folder that vanishes during a sync comes back empty
- **Page:** shared library. **Severity:** low; it needs bad timing. **Status:** OPEN
- **Actual:** when the shared folder was renamed right after a sync, twice the app created a new "Graceland shared library" with empty `items`, `media` and `computers` folders in its place. In several other tries it did not. Graceland correctly said "Folder not reachable" and lost nothing. But a second computer that was pointed at this empty folder offered "Start a new shared library here", which would split the library in two.
- **Correction:** in `main/modules/sharing/folder.ts`, `prepare()` should create folders without `recursive`, so that it fails when the library folder is missing, and only after the marker file has been read again. In `sharing.choose`, treat a folder with `items` but no marker as damaged, not as new.
- **Acceptance:** with the folder removed at any moment of a sync, nothing is created there. Choosing a folder without a marker but with `items` gives a warning.

#### UI-209: The import result mixes different things
- **Page:** import dialog. **Severity:** low. **Status:** OPEN
- **Actual:** "5 things did not come across" listed three real losses, one piece of advice and one hidden slide that **did** come across and can now be shown to the congregation. The advice appears twice and calls the choice "Зураг хэлбэрээр", while the dialog calls it "Яг хэвээр нь, зургаар".
- **Correction:** in `pptx.ts` return losses and notes separately. In `ImportDocument.tsx` count only losses, show the hidden slide first as its own warning, and drop the engine's advice line.
- **Acceptance:** for `rich.pptx` the heading says 3, the hidden slide stands apart, and the advice appears once with the dialog's own name for it.

#### UI-210: Slides from a PDF have no useful name on the phone
- **Page:** `/remote`, slide grid. **Severity:** low. **Status:** OPEN
- **Actual:** an imported PDF shows as "Slide 1", "Slide 2", "Slide 3", each twice in the row. The page's words are known and sit in the notes.
- **Correction:** in `documents.ts`, use the first line of the page's text, up to about 60 characters, as the slide's label, and "Slide N" only when there is none. In `remote.tsx`, do not repeat the label as text.
- **Acceptance:** for `three-pages.pdf` the second row reads "Three points".

#### UI-211: A removed phone is not told why
- **Page:** `/remote`, `/speaker`. **Severity:** low. **Status:** OPEN
- **Actual:** after the operator removed the device, the phone changed from the remote to the code page with no explanation.
- **Correction:** in `connection.ts`, keep a reason when a known token is refused, and show "This device was disconnected on the computer. Type the code to connect again." on the pairing page.
- **Acceptance:** the sentence appears after removal, and not on a first visit.

### 0.2 findings, retested

| ID | Status | Evidence |
|---|---|---|
| UI-112 | VERIFIED | The long text on Doors at Seven shows "1 slide has very small text (35 of 1080 pixels high)". |
| UI-114 | PARTLY | "Until taken down" now matches the button. The rest waits for the owner. |
| UI-116 | PARTLY | Nothing is cut off and no second pass is broken off, also for Korean and for capitals. It left UI-207 behind. |
| UI-117 | VERIFIED | With a panel open, a double click on a slide sends it; a click and Enter 200 ms later sends it; F5 right after Esc works. A second Enter in the message panel still sends nothing. |
| UI-118 | VERIFIED | The closed row reads "Bible: KJV / WEB". |

### Checked and found good

- **Scrolling:** a drag on the list, a 6 px slip on a row, and drags that began on Next and on the cover buttons sent nothing. Choosing a slide takes two touches.
- **Reach:** Next is 234x88 px at the bottom right on the smallest phone, and the lower buttons do not move when a notice appears.
- **Connection loss:** when the server was turned off, the page said "No connection" at once in amber, explained it and greyed its buttons. It came back by itself within 1.4 s of the server's return. Silence without a closed connection was not tested.
- **Pairing:** the link fills in the code and takes it out of the address bar. A wrong code is explained.
- **Lower third:** transparent, and empty for black, clear, logo, a full countdown, a clip and off air.
- **Sharing:** the offer says what will happen before anything does. Pause while live, an unreachable folder, a conflict with both versions linked, and the deletion question (focus on "Keep them") all read well in both languages. "Keep them" brought all 25 songs back. The sidebar status fits at 1440 px, and is an icon with a name at 1100 px.
- **Import:** choices with reasons, a page list that is checked, progress by page, cancel that adds nothing, and a clear refusal of the locked PDF. The table, charts, gradient, group and click steps of `rich.pptx` looked right against the file's contents.
- **Live bar:** no regression seen. A double click on Black, Clear and Logo keeps the cover.

## Round 2

- **Date:** 2026-12-30
- **Build:** the packaged `Graceland.exe`, supplied as commit `051ffc9`; the reviewer did not verify the commit independently.
- **Verdict: PASSED, 91/100.** No critical, high or medium finding is open. Two new low ones are.
- **Scope:** short on the owner's wish. Only UI-201 to UI-211 were run again, and what their fixes touch. This is not a new full review, and everything under "Not assessed" in Round 1 still stands.
- **Network:** the server ran as "This computer only" (127.0.0.1) in every run and was switched off afterwards. For UI-206 only the operator page was told that phones may connect; the server stayed on 127.0.0.1.

### Score

| Area | Round 1 | Round 2 | Reasons |
|---|---|---|---|
| Visual design | 18 | 19/20 | The speaker view uses its space, and Scripture is readable in the livestream. |
| Usability | 17 | 18/20 | Help for a phone that cannot connect, and a clear import result. The help can disappear too early (UI-212). |
| Presentation workflow | 16 | 18/20 | The phone says what the audience sees, and nervous double taps do no harm. Importing no longer stops the clicker. |
| Functionality | 17 | 18/20 | The empty bar and the recreated folder are gone. |
| Accessibility | 9 | 9/10 | Not examined again as a whole. |
| Consistency | 9 | 9/10 | Computer and phone now use the same states. |
| **Total** | **86** | **91/100** | |

### Round 1 findings, retested

| ID | Status | Evidence |
|---|---|---|
| UI-201 | VERIFIED | Amber "Countdown" and "Not showing" within 30 ms, each with a sentence that the words are hidden. The speaker view shows its hidden line in both cases. Restore on the phone ended the countdown on the same slide. |
| UI-202 | VERIFIED | Double taps on Next at 60, 100, 200 and 300 ms moved one slide; four calm taps moved four. Two taps on the same spot of a row at 500 and 650 ms sent nothing. Double clicks on the computer at 100 and 220 ms moved one. |
| UI-203 | VERIFIED | Double taps at 100, 250 and 500 ms left Black, Clear and Logo on. |
| UI-204 | VERIFIED | A three-line verse is 66 px on the tablet with the timer running (71 without) and 40 px on the 360x740 phone. Long Bible text is 47 and 31 px and fits without scrolling. The heading is now "Бадаг 1". See UI-213. |
| UI-205 | VERIFIED | The same passage is 43 px on four lines with the bar and 37 px on three lines with the shadow, inside the lower third and not cut. Songs are unchanged. |
| UI-206 | VERIFIED | Clear steps under the QR codes. Read in Mongolian; the English text was seen in the code only. The steps were not followed on a real phone. See UI-212. |
| UI-207 | VERIFIED | The bar went with the last words after 12.2 s (8 characters) and 20.1 s (47). For 134 and 300 characters the animation was run to its end by hand: the bar was gone at once. The strip's countdown is now 1 to 7 s longer than the words. |
| UI-208 | VERIFIED | The folder was taken away at 12 different moments of a sync and never recreated. A folder with `items` but no main file is refused with a plain explanation. |
| UI-209 | VERIFIED | "3 things did not come across", the hidden slide apart under "Good to know", and the advice once, with the dialog's own name for the choice. |
| UI-210 | VERIFIED | The slides are named "Гэгээн ирээдүй", "Three points" and "Styled". Checked in the saved presentation, not on the phone. |
| UI-211 | VERIFIED | "This device was disconnected on the computer. Type the code to connect again." It is absent on a first visit. |

### Next to the fixes

- **Import while on air:** with the import dialog open, and while the card was working, Page Down moved the live slide. A click on Next worked with the dialog open. The finished card did not open the presentation by itself. The card covers no live button and fits in both languages at 1100x700.
- No console errors in the app, and nothing else was seen to be broken.

### New findings

#### UI-212: The connection help disappears when only OBS is linked
- **Where:** `NetworkSettings.tsx`, `!status.devices.length`. **Severity:** low. **Status:** OPEN
- **Actual:** with one livestream page in the device list and no phone, the help was not shown. It came back when the list was empty.
- **Correction:** `!status.devices.some((d) => d.role !== 'lowerThird')`.
- **Acceptance:** the help stays until a remote or speaker device has connected.

#### UI-213: "Next" shows only the first line in the speaker view
- **Where:** `speaker.css` (`.short-next`), `speaker.tsx`. **Severity:** low. **Status:** OPEN
- **Actual:** on the 1024x768 tablet, the next verse of three short lines read only "Нэгэнтээ төөрсөн…", with most of the row empty beside it.
- **Correction:** in the short form, join the lines with " / ", as the phone remote does.
- **Acceptance:** the row is filled with the next words before it ends in "…".

Parts that were not retested keep their judgement from Round 1.
