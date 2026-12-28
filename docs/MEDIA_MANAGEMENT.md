# Media

Import: identify by magic bytes → reject unsupported → copy into `media/<uuid>.<ext>` → probe with FFmpeg → convert a **copy** if Chromium cannot play it → thumbnail → database row. The user's original file is only ever read.

| Type | Played directly | Converted |
|---|---|---|
| Image | PNG, JPEG, WebP, GIF, safe SVG | BMP, TIFF → PNG |
| Video | MP4/M4V H.264 + AAC, WebM VP8/VP9/AV1 | MOV, MKV, AVI, WMV, HEVC → MP4 H.264/AAC |
| Audio | MP3, WAV, M4A/AAC, OGG, FLAC | WMA, AIFF → M4A |

Without FFmpeg, directly playable files still import (no video thumbnail); others fail with a clear reason. FFmpeg gets an argument array (never a shell), `-protocol_whitelist file,pipe`, a timeout and is killed on quit.

`media://asset/<id>` supports HTTP range requests, needed for seeking. Thumbnails: `media://thumb/<id>`.
