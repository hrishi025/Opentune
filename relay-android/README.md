# NepTune Relay for Android

NepTune Relay is a small Android foreground-service app that gives iPhone Safari a home-network path to YouTube Music. It runs a loopback-only Java proxy on the Android phone and a temporary Cloudflare Quick Tunnel, then shows a QR code for the live player link.

## Use it

1. Confirm the Android phone supports ARM64 (current Android phones normally do), then install the APK from the `NepTune Relay Android` Actions artifact.
2. Connect the Android phone to the Wi-Fi you want YouTube to see, plug it into power, and open the app.
3. Tap **Start relay**. Allow its ongoing notification and, if prompted, exclude it from battery optimization.
4. On the iPhone, scan the app's QR code and open the link in Safari.
5. Play a public track. Keep the Android phone online with the relay service running.

The QR link contains the tunnel URL and a random per-install key. It is a bearer secret: anyone who gets the link can use the relay while the service is running. Keep it private. The app stores the key in its private, non-backed-up preferences.

## What crosses the tunnel

- Safari requests go from the iPhone through Cloudflare's tunnel to the Android phone, then to YouTube and Google Video from the phone's network.
- The relay strips cookies and `Authorization`, and only permits the configured NepTune site origin and HTTPS YouTube player/API or Google Video targets.
- It never asks for a Google password or cookie. The requested video IDs, query text, and media URLs are still visible to YouTube and to Cloudflare as the tunnel operator.
- The temporary Quick Tunnel has no uptime guarantee; its URL changes when the service restarts. Scan the fresh QR code after a restart.

This does not unlock private YouTube libraries or account data. The Vercel proxy remains available as a fallback for development, but YouTube currently challenges its data-center IP.

## Build

Requires JDK 17, Android SDK platform/build tools 35, Go 1.27.4, and internet access.

The workflow `.github/workflows/relay-android.yml` builds the installable debug APK. It fetches cloudflared at pinned commit `735442ba3f83806cb7e9c350d94b1b3904de1638` (2026.12.0), applies the Android DNS resolver hook in `cloudflared/neptune_android_dns.go`, builds an ARM64 Android executable, includes the dependency license texts in APK assets, runs Gradle tests/lint, and uploads the APK artifact for 30 days.

For a local Gradle build, build the same pinned cloudflared binary for ARM64 into `app/src/main/jniLibs/arm64-v8a/libcloudflared.so` first, then run:

```sh
./gradlew testDebugUnitTest lintDebug assembleDebug
```

The app is currently prototype software and has not yet been installed on a physical Android phone. A real phone/Safari playback test is still required.
