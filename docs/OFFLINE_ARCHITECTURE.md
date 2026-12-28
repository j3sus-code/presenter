# Offline

There is no online code path. Fonts, both bundled Bible translations (WEB, KJV), themes and FFmpeg ship in the installer. The CSP blocks remote origins and the session's `webRequest` cancels any http(s)/ws request in production builds, so an accidental dependency fails in testing rather than in church.

Translation licences: WEB is public domain. KJV is public domain in most countries; Crown copyright applies in the UK. Other translations must be imported by a user who holds the right to use them.
