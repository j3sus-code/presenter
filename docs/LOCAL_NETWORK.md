# Phone remote, speaker view and livestream (0.3)

One small web server inside the app, **off until the operator turns it on**. It is an extra: if it fails or is off, the service runs exactly as before.

| Page | For | Shows | Can do |
|---|---|---|---|
| `/remote` | A trusted phone or tablet | Slide list with words, what is on air and next, covers, timers | Next, previous, go to a slide, black, clear, logo, restore, sermon timer |
| `/speaker` | The preacher's phone or tablet | Current and next words, the slide's notes, clock, sermon timer large | Nothing |
| `/lower-third` | OBS (Browser source) | Current words on a transparent background, along the bottom | Nothing |

NDI is not built in: its SDK has licence terms that do not fit an open-source app. OBS can take `/lower-third` directly and send NDI with the free DistroAV plugin.

## Rules

- Listens on the chosen port (default 8317) on private addresses only: requests whose remote address is not loopback, RFC 1918, link-local or IPv6 ULA are refused. With "This computer only" it binds to 127.0.0.1; that is enough for OBS on the same machine.
- **Pairing:** a 6-digit code shown in the app, also inside the QR code. A phone exchanges it for a random 256-bit token kept in that phone's storage. Each role (remote, speaker, lower third) has its own token kind; a speaker token cannot send commands. The operator sees the connected devices and can remove one or all. A new code at each start of the server and on request. Tokens are stored hashed.
- Five wrong codes from one address within a minute: that address waits a minute. Codes are compared in constant time.
- `Host` must be an address of this computer or localhost (stops DNS rebinding). State-changing requests need the token in an `Authorization` header, JSON, and a matching `Origin`. No CORS headers, no cookies.
- Commands go through the same `LiveController` and the same double-trigger guard as keys. The remote cannot start a presentation from the library, edit, delete, open files or see the library.
- Slide **notes** go to `/speaker` and nowhere else. Media files and file names are never served; pages show words only.
- Pages are the app's own bundled files from a fixed list, with a strict CSP. Bodies ≤ 4 KB; ≤ 20 devices.
- The connection is plain HTTP, because a church computer has no certificate for its address. Someone already on the same Wi-Fi could read the traffic. The app says so: use the church's own protected Wi-Fi, not an open guest network.
- Live updates use server-sent events with a heartbeat; a phone that loses the connection says so within 5 s, greys its buttons and reconnects by itself. A command is never queued for later.
- Windows asks once whether to allow Graceland on the network; the app explains this beforehand.
