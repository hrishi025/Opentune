# iOS Safari Support Implementation Guide

## What Has Been Built

A backend API server that enables iOS Safari users to use the Opentune web player without installing any app or extension. The server acts as a proxy that does what the Chrome/Firefox extension does.

## Architecture

```
Chrome/Firefox → Extension (existing) → YouTube Music API
iOS Safari → Backend API (new) → YouTube Music API
Desktop Electron → Native Bridge (existing) → YouTube Music API
```

## Files Created

### Backend Server (`api-server/`)
- `src/server.ts` - Main Express server
- `src/routes/youtube.ts` - YouTube API proxy endpoints
- `src/routes/auth.ts` - Authentication/session endpoints
- `src/routes/stream.ts` - Audio streaming proxy
- `src/middleware/youtube-sign.ts` - SAPISIDHASH signing logic
- `src/storage/sessions.ts` - Session storage (in-memory, upgrade to Redis for production)
- `package.json` - Dependencies
- `tsconfig.json` - TypeScript configuration
- `.env.example` - Environment variables template
- `test-client.html` - Test UI for the backend API
- `README.md` - Server documentation

### Web App Modifications (`web/shared/src/bridge/`)
- `backend-bridge.ts` - Backend API bridge implementation
- `client.ts` - Updated to include `detectBridge()` for auto-detection
- `index.ts` - Updated exports

## Setup Instructions

### 1. Install Node.js

Download and install Node.js 18+ from https://nodejs.org/

### 2. Install Backend Dependencies

```bash
cd Opentune/api-server
npm install
```

### 3. Configure Environment

```bash
cp .env.example .env
```

Edit `.env`:
```env
PORT=3001
ALLOWED_ORIGINS=https://justshivv.github.io,http://localhost:5173
SESSION_SECRET=your-secret-key-change-this
```

### 4. Start the Backend Server

Development:
```bash
npm run dev
```

Production:
```bash
npm run build
npm start
```

Server will run on `http://localhost:3001`

### 5. Test the Backend API

Open `test-client.html` in a browser:
```bash
# Simple approach: just open the file in your browser
open test-client.html
# Or serve it with a simple HTTP server
npx serve .
```

Follow the instructions in the test client:
1. Click "Create Session" to get a session ID
2. (Optional) Add YouTube cookies after signing in to music.youtube.com
3. Enter a search query and click "Search"

### 6. Test with Web Player

The web app now auto-detects the environment:
- If Chrome/Firefox extension is available → uses extension
- If iOS Safari or no extension → uses backend API

To test on iOS Safari:
1. Deploy the backend server to a cloud platform (see below)
2. Update the backend URL in `web/shared/src/bridge/backend-bridge.ts`
3. Build the web app: `cd web && pnpm build:site`
4. Deploy to GitHub Pages or your hosting
5. Open in iOS Safari with `?useBackend=true&apiUrl=YOUR_BACKEND_URL`

## Deployment

### Option 1: Vercel (Recommended)

1. Install Vercel CLI: `npm i -g vercel`
2. In the api-server directory:
   ```bash
   vercel
   ```
3. Follow the prompts
4. Set environment variables in Vercel dashboard

### Option 2: Railway

1. Install Railway CLI: `npm i -g railway`
2. Login: `railway login`
3. Deploy: `railway up`

### Option 3: Render

1. Push code to GitHub
2. Create new web service on Render
3. Connect repository
4. Add environment variables
5. Deploy

### Option 4: Fly.io

1. Install Fly CLI: `curl -L https://fly.io/install.sh | sh`
2. Login: `fly auth login`
3. Deploy:
   ```bash
   fly launch
   fly deploy
   ```

## API Endpoints

### Authentication

#### POST /api/auth/session
Create a new session.

**Response:**
```json
{
  "sessionId": "abc123..."
}
```

#### POST /api/auth/youtube/cookies
Store YouTube cookies after sign-in.

**Request:**
```json
{
  "sessionId": "abc123...",
  "cookies": {
    "SAPISID": "value",
    "SID": "value",
    "__Secure-3PSID": "value"
  },
  "authUser": "0"
}
```

#### DELETE /api/auth/session/:sessionId
Delete a session (sign out).

### YouTube API

#### GET /api/youtube/search
Search YouTube Music.

**Query params:**
- `query`: Search query
- `sessionId`: User session ID

#### GET /api/youtube/video/:videoId
Get video details.

**Query params:**
- `sessionId`: User session ID

#### GET /api/youtube/auth/status
Check authentication status.

**Query params:**
- `sessionId`: User session ID

### Streaming

#### GET /api/stream
Proxy audio stream.

**Query params:**
- `url`: Audio stream URL (from googlevideo.com)
- `sessionId`: User session ID

## How It Works

### Request Signing (SAPISIDHASH)

The backend implements the same signing algorithm as the extension:

```typescript
Authorization: SAPISIDHASH <timestamp>_<sha1(timestamp + " " + cookie + " " + origin)>
```

This makes YouTube think the request comes from its own origin.

### Header Modification

The backend adds these headers to requests:
```
Origin: https://music.youtube.com
Referer: https://music.youtube.com/
X-Origin: https://music.youtube.com
```

### CORS Bypass

The backend adds CORS headers to responses:
```
Access-Control-Allow-Origin: *
Access-Control-Allow-Headers: *
```

## Limitations & Future Improvements

### Current Limitations

1. **Manual Cookie Extraction**: Users must manually copy cookies from browser DevTools
   - **Solution**: Implement proper OAuth 2.0 flow

2. **In-Memory Session Storage**: Sessions are lost on server restart
   - **Solution**: Use Redis or a database

3. **No Rate Limiting**: API can be abused
   - **Solution**: Add rate limiting middleware

4. **Limited Method Support**: Not all bridge methods are implemented
   - **Solution**: Implement remaining methods (lyrics, Spotify, etc.)

### Future Improvements

- [ ] Implement OAuth 2.0 flow for YouTube Music
- [ ] Add Redis for session storage
- [ ] Add rate limiting
- [ ] Add request logging
- [ ] Implement lyrics fetching endpoint
- [ ] Add Spotify API proxy
- [ ] Add Last.fm integration
- [ ] Implement WebSocket for real-time events
- [ ] Add health monitoring
- [ ] Add metrics/analytics

## Security Notes

1. **Use HTTPS in production**: Always use HTTPS for the backend API
2. **Strong SESSION_SECRET**: Use a cryptographically secure random string
3. **Validate Origins**: Only allow requests from trusted origins
4. **Session Expiration**: Sessions expire after 7 days
5. **Input Validation**: Validate all user inputs
6. **Rate Limiting**: Prevent API abuse
7. **Monitoring**: Log suspicious activity

## Testing Checklist

- [ ] Backend server starts successfully
- [ ] Health check endpoint returns 200
- [ ] Session creation works
- [ ] Cookie storage works
- [ ] Search API works with valid cookies
- [ ] Video details API works
- [ ] Stream proxy works
- [ ] Web app detects backend bridge on iOS
- [ ] Web app uses extension on Chrome/Firefox
- [ ] Session cleanup works

## Troubleshooting

### Server won't start
- Check Node.js version (18+)
- Run `npm install` to ensure dependencies are installed
- Check port 3001 is not already in use

### API returns 401
- Check session ID is valid
- Check cookies are stored
- Check cookies haven't expired

### CORS errors
- Check ALLOWED_ORIGINS includes your domain
- Check backend URL is correct in web app

### YouTube returns 403
- Check cookies are valid
- Check SAPISID is present
- Check authUser is correct

## Support

For issues or questions:
1. Check the README in `api-server/`
2. Check the test client at `test-client.html`
3. Review the implementation in `src/`
