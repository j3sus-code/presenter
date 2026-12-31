# PDF and PowerPoint import (0.3)

| | As pictures | Editable |
|---|---|---|
| PDF | Always | – |
| PowerPoint | Needs PowerPoint or LibreOffice on this computer | Always |
| Looks like the original | Exactly, one still picture per slide | Roughly |
| Words can be changed or restyled | No | Yes |

The operator chooses after picking the file; the app says plainly which choices exist here and why. With neither program installed it explains that LibreOffice is free.

## PDF

- pdf.js (bundled) draws the pages in a hidden, sandboxed window without network or file access: a damaged or hostile PDF cannot reach the main process. Scripts, forms, links and embedded files in a PDF are ignored.
- Each page fits a 1920x1080 stage; pictures are drawn at up to 2560 px on the long side, stored as media (category "presentation", in a collection named after the file) and shown on black. PNG or JPEG, whichever is smaller without visible loss.
- One page at a time, with progress and cancel. Cancelling removes what was made. Limits: 500 MB, 500 pages. A password-protected PDF is refused in plain words.
- The page's words, when it has any, go into the slide's notes, so search and the speaker view have them.

## PowerPoint as pictures

The file is copied to a temporary folder and converted to PDF there, then handled as above.
- **PowerPoint** (Windows) through its automation interface: opened read-only and without a window, macros disabled, closed again only if Graceland started it.
- **LibreOffice** with its own temporary profile: `soffice --headless --convert-to pdf`, found at its standard places only, never through PATH.
- Arguments are passed as a list, never through a shell; two minutes at most, then stopped. Notes are read from the .pptx itself.

## PowerPoint as editable slides

As in 0.1 (text, pictures, simple shapes, solid backgrounds, notes), and now:
- **Tables:** cells become text elements on filled rectangles, with their colours; merged cells respected.
- **Charts:** bar, column, line and pie charts are drawn from the numbers saved in the file as shapes and text, plainly labelled. Other kinds use the picture saved in the file if there is one, otherwise are reported.
- **Gradient and picture backgrounds, groups, rotation.**
- **Build animations:** with "One slide per click", entrance effects on click become a sequence of slides. Emphasis, exit and motion effects are reported, not imported.
- Whatever is left out is listed, with the slide's number, and "As pictures" is suggested when it is available.

Complete PowerPoint compatibility is not claimed.

## As built

Tested with LibreOffice on Windows. The PowerPoint route and LibreOffice on macOS and Linux are written but have not been run. The slices of a pie chart are one picture with text labels. Arrows and other special shapes, and scatter, area and radar charts, are reported instead of imported.
