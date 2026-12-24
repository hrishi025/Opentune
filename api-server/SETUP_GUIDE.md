# iOS Safari playback setup

Vercel's API deployment is healthy, but YouTube blocks playback from its data-center IP. For actual Safari playback, use the NepTune Relay Android app in `relay-android/`.

1. Build and install the `NepTune Relay` APK on an Android phone (the GitHub Actions workflow produces an installable artifact).
2. Connect the Android phone to home Wi-Fi, plug it into power, and open the app.
3. Tap **Start relay** and leave the app running. Approve notifications and disable battery optimization for the app if Android asks.
4. On the iPhone, scan the QR code displayed in the Android app and open the player link in Safari.
5. Try a search and play a public track. The player saves the relay URL in that Safari profile; after a tunnel restart, scan the new QR code.

The app sends requests through the Android phone's connection and does not need a YouTube login, cookie, password, or account token. The QR link contains a private relay key; anyone with the link can use the proxy while the Android service is running. Treat it like a password.

The temporary Cloudflare Quick Tunnel changes address when it restarts and has no uptime guarantee. The Android phone must stay online and powered. This is experimental until tested on the user's actual iPhone and Android phone.

The Vercel API remains available for development at `https://api-server-five-gamma.vercel.app`. Its health check does not verify YouTube playback; YouTube currently challenges its data-center IP.
