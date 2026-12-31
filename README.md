# Graceland

Offline-first church presentation and worship management for Windows, macOS and Linux, in English and Mongolian. Electron, React, TypeScript, SQLite.

- Lyrics, Bible passages, sermon slides, announcements and media on a separate audience display; also two languages on one slide
- Service plans, background music, countdowns, a sermon timer, and messages over the slide
- PDF and PowerPoint import; OpenLP and OpenLyrics songs
- Phone remote, speaker view and a livestream lower third for OBS, over the church's own network
- A library shared between computers through any folder, without a server

**Status:** pre-release. Read [docs/RELEASE_READINESS.md](docs/RELEASE_READINESS.md) before using it in a service.

## Run it

Needs Node.js 22.13 or newer. The first install downloads Electron and FFmpeg (about 200 MB); after that everything works offline.

```
npm install
npm run dev        # development, with reload
npm run build      # production bundles in out/
npm start          # run the production build
```

If Electron's download was skipped: `node node_modules/electron/install.js`.

**Windows path length:** keep the project in a short folder such as `C:\dev\Graceland`. Long base paths can exceed the 260-character limit during packaging.

## Data

The SQLite database is created and migrated on first start; there is no set-up step. Songs, media and backups live in Electron's user-data folder (Settings > About Graceland shows it). Set `GRACELAND_DATA_DIR` to use another folder, for example on a USB drive.

FFmpeg comes from the `ffmpeg-static` package and is used only while importing media.

## Test

```
npm run check              # typecheck, lint, unit and integration tests
npm run build && npm run test:e2e   # drives the real app; opens windows
```

## Package

| Platform | Command | Build on |
|---|---|---|
| Windows (installer) | `npm run package:win` | Windows |
| macOS (dmg) | `npm run package:mac` | macOS |
| Linux (AppImage, deb) | `npm run package:linux` | Linux |

Run `npm install` on the target platform first: the FFmpeg binary is platform-specific. Output goes to `release/`. Builds are unsigned, so Windows SmartScreen and macOS Gatekeeper will warn until you add a certificate.

## Backup and restore

In the app: Settings > Backup and restore. See the [user guide](docs/USER_GUIDE.md#backup-and-restore).

An encrypted backup is stored in `backups/graceland-backup.enc`. To decrypt it:

```
openssl enc -d -aes-256-cbc -pbkdf2 -in backups/graceland-backup.enc -out backup.graceland-backup -pass pass:YOUR_KEY
```

Then restore the decrypted `.graceland-backup` file from Settings > Backup and restore > Restore.

## Documentation

[Operator guide](docs/OPERATOR_GUIDE.md) · [User guide](docs/USER_GUIDE.md) · [Keyboard shortcuts](docs/KEYBOARD_SHORTCUTS.md) · [Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Presentation engine](docs/PRESENTATION_ENGINE.md) · [Database](docs/DATABASE_DESIGN.md) · [Design system](docs/DESIGN_SYSTEM.md)

After editing a guide, run `node scripts/build-guide.mjs` to refresh the in-app copy.

## Licence

Graceland's own code is under the [MIT License](LICENSE). The software and texts it includes keep their own terms:

- `ffmpeg-static` ships a **GPL-3.0** FFmpeg build. Distributing it carries GPL obligations; swap in an LGPL build if that does not suit you.
- World English Bible: public domain. King James Version: public domain except in the United Kingdom.
- Bundled fonts: SIL Open Font License.
- Everything else that ships in the app: `resources/THIRD_PARTY_LICENSES.txt`, made by `node scripts/licenses.mjs`.

The Windows installer shows the MIT License and installs it as `LICENSE.txt`.
