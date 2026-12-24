# Safari setup

The web player uses `https://api-server-five-gamma.vercel.app` for iOS Safari unless `VITE_SAFARI_API_URL` overrides it.

1. Deploy `api-server/` to Vercel and make sure production URLs are public while preview deployments remain protected.
2. Verify `https://YOUR_API_DOMAIN/health` returns `status: ok` and `mode: anonymous`.
3. Set `ALLOWED_ORIGINS` to the exact Pages origin, such as `https://hrishi025.github.io`.
4. If the API domain differs from the default, rebuild the web app with `VITE_SAFARI_API_URL=https://YOUR_API_DOMAIN`.
5. Open `https://hrishi025.github.io/Opentune/player/` in iOS Safari and try a public search/track.

Safari runs in guest mode: private library access and Google sign-in are not available. Never copy Google cookies into the API.

The API health check does not verify YouTube availability. If search or playback fails after the health check succeeds, YouTube may be rejecting the proxy's data-center requests; the Vercel response and player error are the next diagnostics.
