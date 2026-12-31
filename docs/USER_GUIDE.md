# User guide

Graceland speaks English and Mongolian: Settings > General, or the View menu.

Everything in Graceland is stored on this computer and works without the internet.

## Songs

**Songs > New song**, then type the sections or use **Paste lyrics**. Headings such as `Verse 1`, `[Chorus]` or `Bridge:` start a section. Without headings, each blank line starts a new verse.

- **Slides** are made for you. Choose the lines per slide; lines are shared out evenly and words are never split. A blank line inside a section always starts a new slide.
- **Arrangements** set the sung order, including repeats, without copying text.
- **Second language:** write a translation beside each section, line for line. It appears smaller, below the first.
- **Present** uses the song as it is. **Make presentation** makes an editable copy of the slides; later edits to the song do not change that copy.
- Import: plain text, OpenLyrics XML, `.graceland` files and whole OpenLP song databases (`.sqlite`). From OpenLP, chords are removed, the songbook becomes the category and the songbook number is added to the title, so searching for the number finds the song. Songs you already have are not added twice.

You are responsible for the licence to project copyrighted songs. The copyright line can be shown on the first slide.

## Bible

Type a reference such as `John 3:16-18` or `Ps 23`, or pick book, chapter and verses. Shift-click selects a range; Ctrl-click adds single verses. A reading may run into the next chapter: `John 3:36-4:3`, or Shift-click after changing chapter.

To show two translations together, choose a second one. In a service, each reading keeps its own choice.

The World English Bible and the King James Version are included. The King James Version is under Crown copyright in the United Kingdom. To add another translation, import a Graceland JSON, OSIS or Zefania file that you have the right to use. Every slide names its translation.

## Presentations

Open or create one, then use the slide grid to order slides and **Edit slide** to change one. Double-click text to edit it. Changes save by themselves; the top of the page says when. Text that is too long for its box is made smaller to fit.

**PDF and PowerPoint files** can come in two ways:

- **Exact pictures:** each page looks just as it was designed, but its words cannot be changed. A PDF always works. A PowerPoint file needs PowerPoint or LibreOffice on this computer; LibreOffice is free.
- **Editable:** for PowerPoint only. Text, pictures, tables and simple charts become parts you can change, and may look a little different. The import lists what it left out.

## Media

Import files or drop them on the Media Library. Your original files are copied, never changed. Videos that cannot be played directly are converted during import, which can take a while for long files. Deleting something first shows where it is used.

## Services

Start from a template or a blank plan, add items and drag them into order. Set how long each takes to see the total. **Save as template** keeps a plan for reuse. An exported service file includes its songs, slides and media, ready for another computer.

## Announcements

Give an announcement a start and an expiry date and it appears in the announcement loop only between them. A service can include one announcement or all that are current.

## Templates

The built-in themes cannot be changed; duplicate one to make your own. Themes set fonts, colours, background, text position and transition.

## Phones and livestream

Turn this on in Settings > Phones and livestream. Nothing leaves your own network, and everything else works the same without it.

- **Phone remote:** scan the code with a phone on the same Wi-Fi to change slides and cover the screen. A phone cannot open, edit or delete anything.
- **Speaker view:** the preacher sees the current and next words, the notes, a clock and the sermon timer on a phone or tablet.
- **Livestream:** in OBS, add a Browser source with the address Graceland gives you, 1920 wide and 1080 high. The words appear along the bottom of your picture.

Use the church's own protected Wi-Fi, never an open guest network. Remove a phone from the list when somebody should no longer have control. Phones switch their screen off by themselves; set a longer time on the phone.

## Shared library

Several computers can share songs, presentations, services, announcements, templates and media through a folder they can all reach: a network folder, Google Drive, OneDrive, or a USB stick. Each computer keeps its own complete copy, so it also works without a connection.

- Choose the folder in Settings > Shared library on the first computer, then the same folder on the others.
- If two people change the same song, both versions are kept and Graceland tells you.
- Nothing is synced while you are live.
- Use the same version of Graceland on all computers. Restoring a backup turns sharing off; join again afterwards.
- Bible translations, settings and backups are not shared.

## Backup and restore

**Settings > Backup and restore.** Back up with media to move to a new computer; without media for a quick, small copy. Use **Save a copy** to put the backup on a USB stick: a backup on the same disk does not protect against that disk failing.

Restoring replaces the whole library. Graceland checks the backup first and backs up the current library, so a restore can be undone. You cannot restore while live.
