# iOS Safari playback status

The Vercel proxy deploys and passes health checks, but YouTube blocks its data-center IP with a bot challenge. A YouTube TV device sign-in did not fix this: YouTube returned "The page needs to be reloaded." from the TV client and `INVALID_ARGUMENT` for the others. Anonymous YouTube requests from a home PC did return audio streams.

The replacement path is `relay-android/`: an Android app runs the allowlisted proxy on the phone and exposes it through a temporary HTTPS Cloudflare Quick Tunnel. Scan the app's QR code from iPhone Safari; it opens the Pages player with the relay URL and a random access key, which are saved in that Safari profile. No YouTube sign-in is needed.

## Relay behavior

- The Java proxy listens only on `127.0.0.1`; cloudflared is the only path from the public tunnel.
- It forwards anonymous YouTube player/API calls and Google video byte-range requests only.
- It drops cookies and authorization headers, checks both the player origin and a per-install relay key, and allowlists HTTPS YouTube/GoogleVideo hosts and paths.
- The Android foreground service holds CPU/Wi-Fi locks while active. The phone must remain powered and online; Android battery optimization and OEM task killers may still stop it.
- Quick Tunnel links are temporary and change when the tunnel restarts. The QR link is a bearer secret; anyone with it can use the relay while it runs.

## Limitations

- Quick Tunnels have no uptime guarantee and require network access to Cloudflare. A custom named tunnel/domain is a future option for a stable address.
- YouTube's internal endpoints are unofficial and can change. Vercel health does not prove YouTube playback.
- Safari playback through the Android app still needs a real Android/iPhone end-to-end test; this is not yet a claim of working release support.
- This path is guest-only and does not enable a user's private library, likes, or playlists.

Never paste Google cookies or passwords into the proxy. The experimental YouTube device sign-in is removed from the Safari player; if it was approved earlier, remove the old browser token by reloading the updated player and revoke the account connection at `https://myaccount.google.com/connections`.
