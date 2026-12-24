# iOS Safari support status

The player can identify iOS Safari and select a separate anonymous proxy transport. The web/API builds pass, and the public Vercel health and YouTube bootstrap routes respond. This is an experimental compatibility path, not full extension parity; actual search and song playback in iOS Safari are still unverified.

## What the Safari path does

- Proxies the player's anonymous YouTube Music/YouTube bootstrap and InnerTube requests through `api-server/`.
- Proxies `googlevideo.com` requests used by the Shaka/SABR player, preserving byte ranges and binary request bodies.
- Restricts upstream requests to HTTPS YouTube player paths and Google video hosts.
- Uses the existing extension path unchanged on Chrome, Firefox, and desktop.

## What it does not do

- Safari mode is guest-only. It does not read Safari's YouTube cookies, accept Google cookies, sign requests, or access personal library data.
- YouTube's internal endpoints are unofficial and can change or block data-center traffic. Vercel health does not prove that search or playback will work.
- Proxy traffic passes through the configured API host. Do not use it for credentials or private account data.
- The production API is public for the Pages app. An Origin allowlist is not authentication; non-browser clients can spoof an Origin header.

## Configuration

The web app defaults to `https://api-server-five-gamma.vercel.app`. Override it at build time with `VITE_SAFARI_API_URL` if the API domain changes. The API must allow the page origin in `ALLOWED_ORIGINS` (default: `https://hrishi025.github.io`).

The Vercel API must be publicly reachable on production URLs, while previews remain protected. Verify `/health` returns `status: ok` and `mode: anonymous`, then test a public search and track in iOS Safari. A successful Pages deployment only proves the site loads; it does not prove Safari playback works.

Never paste Google cookies into the backend. The obsolete cookie/session prototype was removed.
