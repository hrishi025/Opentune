# Opentune Safari Proxy

This small API is an anonymous transport proxy for the web player on iOS Safari. It forwards the YouTube requests the player already makes and streams `googlevideo.com` media responses with byte-range support.

## Privacy and scope

- Guest mode only: it does not sign in to Google or access a user's library, likes, or private playlists.
- It never accepts, stores, or forwards Google cookies, passwords, or authorization tokens.
- It only forwards HTTPS requests to a narrow set of YouTube player/API paths and Google video hosts.
- The browser origin allowlist is configured with `ALLOWED_ORIGINS`; the default is the `hrishi025.github.io` Pages origin and local Vite development.
- The production endpoint is public for the Pages app. CORS and an Origin check are not authentication; non-browser clients can spoof an Origin header.
- Requests and media URLs pass through the proxy, so the proxy operator can observe those requests. Google may block data-center traffic or change the undocumented endpoints at any time.

Do not add a cookie-upload or manual-cookie sign-in flow to this service.

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

The app is configured for the deployed API URL by default. For local Safari testing, set `VITE_SAFARI_API_URL` in the web app's build environment to the reachable HTTPS URL for this server. A phone cannot reach a developer machine's `localhost`; use a trusted HTTPS tunnel only if you understand that its operator can see proxy traffic.

Check `http://localhost:3001/health` for the anonymous mode status. The YouTube proxy rejects requests without an allowed browser `Origin`.

## Deploy to Vercel

From this directory:

```sh
vercel
vercel --prod
```

The Vercel project must allow public production requests; keep Deployment Protection on preview deployments and off for production URLs. Set `ALLOWED_ORIGINS` in the Vercel project if the web player's origin changes. The site uses `VITE_SAFARI_API_URL` at build time, so update the web build variable if the API URL changes. Consider Vercel usage alerts because this public proxy can consume function and bandwidth quota.

After deployment, `GET /health` should return JSON with `"status":"ok"` and `"mode":"anonymous"`.

## Limitations

This is not an official YouTube API. Guest browsing/playback depends on YouTube's current internal endpoints, anti-abuse checks, network policies, and Vercel's function limits. A successful health check confirms only that the API is deployed; it does not prove that YouTube will allow a search or song stream. Signed-in features require a local Safari Web Extension or a native app and are intentionally not emulated here.
