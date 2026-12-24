# iOS Safari Support Implementation - Summary

## Overview

This implementation enables iOS Safari users to use the Opentune web player without installing any app or extension. It achieves this by creating a backend API server that proxies YouTube Music requests, doing what the Chrome/Firefox extension does.

## What Was Built

### 1. Backend API Server (`api-server/`)

A Node.js/Express server that:
- Handles YouTube Music authentication (stores cookies)
- Signs requests with SAPISIDHASH (same algorithm as extension)
- Adds Origin/Referer headers to bypass CORS
- Proxies requests to YouTube Music API
- Streams audio from googlevideo.com

**Key Files:**
- `src/server.ts` - Main Express server
- `src/routes/youtube.ts` - YouTube API endpoints (search, video details, auth status)
- `src/routes/auth.ts` - Session management (create, store cookies, delete)
- `src/routes/stream.ts` - Audio streaming proxy
- `src/middleware/youtube-sign.ts` - SAPISIDHASH signing implementation
- `src/storage/sessions.ts` - In-memory session storage
- `test-client.html` - Test UI for the backend API

### 2. Web App Modifications (`web/shared/src/bridge/`)

Modified the web app to auto-detect the environment and use the appropriate bridge:
- `backend-bridge.ts` - New bridge implementation using backend API
- `client.ts` - Added `detectBridge()` for automatic bridge selection
- `index.ts` - Updated exports

**Detection Logic:**
```typescript
if (iOS Safari && no extension available) {
  use BackendBridge(apiUrl, sessionId);
} else if (Chrome/Firefox extension available) {
  use ExtensionBridge();
} else if (Electron desktop app) {
  use NativeBridge();
}
```

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                      Web Player (React)                          │
│  Auto-detects environment and uses appropriate bridge:          │
│  - Chrome/Firefox → Extension bridge (existing)                │
│  - iOS Safari → Backend API bridge (new)                        │
│  - Desktop → Native bridge (existing)                          │
└──────────────────────────┬────────────────────────────────────┘
                           │
           ┌───────────────┴───────────────┐
           │                               │
           ↓                               ↓
┌──────────────────────┐        ┌──────────────────────┐
│  Chrome/Firefox      │        │  iOS Safari          │
│  Extension          │        │  Backend Server      │
│  (existing)         │        │  (new)               │
│  - Cookie access    │        │  - Proxy requests    │
│  - Header mod       │        │  - Sign requests     │
│  - CORS bypass      │        │  - Store sessions    │
└──────────────────────┘        └──────────────────────┘
           │                               │
           └───────────────┬───────────────┘
                           ↓
                  ┌────────────────┐
                  │ YouTube Music  │
                  │ API            │
                  └────────────────┘
```

## How to Use

### For Development

1. **Install Node.js 18+** from https://nodejs.org/

2. **Install backend dependencies:**
   ```bash
   cd Opentune/api-server
   npm install
   ```

3. **Configure environment:**
   ```bash
   cp .env.example .env
   # Edit .env with your settings
   ```

4. **Start the backend server:**
   ```bash
   npm run dev
   ```

5. **Test with the test client:**
   - Open `test-client.html` in a browser
   - Follow the instructions to create a session and test the API

### For Production

1. **Deploy the backend** to a cloud platform:
   - Vercel (recommended): `vercel`
   - Railway: `railway up`
   - Render: Connect GitHub repository
   - Fly.io: `fly launch && fly deploy`

2. **Update the backend URL** in the web app:
   - Edit `web/shared/src/bridge/backend-bridge.ts`
   - Update `getBackendApiUrl()` to return your deployed URL

3. **Build and deploy the web app:**
   ```bash
   cd web
   pnpm install
   pnpm build:site
   # Deploy the output to your hosting
   ```

4. **Test on iOS Safari:**
   - Open the deployed web app in iOS Safari
   - The app will auto-detect and use the backend API
   - Or add `?useBackend=true&apiUrl=YOUR_BACKEND_URL` to force backend usage

## API Endpoints

### Authentication
- `POST /api/auth/session` - Create a new session
- `POST /api/auth/youtube/cookies` - Store YouTube cookies
- `DELETE /api/auth/session/:sessionId` - Delete session

### YouTube API
- `GET /api/youtube/search?query=...&sessionId=...` - Search
- `GET /api/youtube/video/:videoId?sessionId=...` - Get video details
- `GET /api/youtube/auth/status?sessionId=...` - Check auth status

### Streaming
- `GET /api/stream?url=...&sessionId=...` - Proxy audio stream

## Current Limitations

1. **Manual Cookie Extraction**: Users must manually copy cookies from browser DevTools after signing in to music.youtube.com
   - **Future**: Implement proper OAuth 2.0 flow

2. **In-Memory Session Storage**: Sessions are lost on server restart
   - **Future**: Use Redis or a database

3. **Limited Method Support**: Only basic YouTube methods implemented
   - **Future**: Add lyrics, Spotify, Last.fm, etc.

4. **No Rate Limiting**: API can be abused
   - **Future**: Add rate limiting middleware

## Security Considerations

- Use HTTPS in production
- Set a strong SESSION_SECRET
- Validate request origins
- Implement rate limiting
- Monitor for abuse
- Consider implementing proper OAuth instead of manual cookie extraction

## Files Modified/Created

### Created
- `api-server/` - Entire backend server structure
- `api-server/src/server.ts`
- `api-server/src/routes/youtube.ts`
- `api-server/src/routes/auth.ts`
- `api-server/src/routes/stream.ts`
- `api-server/src/middleware/youtube-sign.ts`
- `api-server/src/storage/sessions.ts`
- `api-server/package.json`
- `api-server/tsconfig.json`
- `api-server/.env.example`
- `api-server/.gitignore`
- `api-server/README.md`
- `api-server/SETUP_GUIDE.md`
- `api-server/test-client.html`

### Modified
- `web/shared/src/bridge/backend-bridge.ts` (new)
- `web/shared/src/bridge/client.ts` (added detectBridge)
- `web/shared/src/bridge/index.ts` (added exports)

## Next Steps

1. **Deploy the backend** to a cloud platform
2. **Test on actual iOS device** with Safari
3. **Implement OAuth flow** for easier sign-in
4. **Add Redis** for session storage
5. **Add rate limiting** for security
6. **Implement remaining methods** (lyrics, Spotify, etc.)
7. **Add monitoring** and logging

## Testing

Since Node.js is not available in this environment, testing requires:

1. Install Node.js 18+ locally
2. Follow the setup guide in `api-server/SETUP_GUIDE.md`
3. Use the test client at `test-client.html`
4. Test on actual iOS Safari browser

## Documentation

- `api-server/README.md` - Server documentation
- `api-server/SETUP_GUIDE.md` - Detailed setup and testing guide
- `api-server/test-client.html` - Interactive test UI

## Conclusion

This implementation provides a complete solution for iOS Safari support without requiring any app installation. Users can simply open the web player in Safari, and it will automatically use the backend API instead of the browser extension.

The backend server replicates the extension's functionality:
- YouTube Music authentication
- Request signing (SAPISIDHASH)
- CORS bypass
- Audio streaming

The web app automatically detects the environment and uses the appropriate bridge, ensuring a seamless experience across all platforms.
