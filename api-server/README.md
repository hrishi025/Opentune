# Opentune API Server

Backend API server for Opentune web player - enables iOS Safari support by proxying YouTube Music API requests.

## What This Does

This server acts as a replacement for the Chrome/Firefox extension for browsers that can't install extensions (like iOS Safari). It:

1. **Handles YouTube Music authentication** - Stores user cookies securely
2. **Signs requests** - Computes SAPISIDHASH like the extension does
3. **Adds headers** - Adds Origin/Referer headers to bypass CORS
4. **Proxies requests** - Forwards requests to YouTube and returns responses
5. **Streams audio** - Proxies audio streams from googlevideo.com

## Architecture

```
iOS Safari (Web Player)
    ↓ HTTPS requests
Your Backend Server (this)
    ↓ HTTP with proper headers
YouTube Music API
```

## Installation

```bash
cd api-server
npm install
```

## Configuration

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

Edit `.env`:
- `PORT`: Server port (default: 3001)
- `ALLOWED_ORIGINS`: Comma-separated list of allowed origins
- `SESSION_SECRET`: Secret for encrypting sessions (change in production)

## Running

Development:
```bash
npm run dev
```

Production:
```bash
npm run build
npm start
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

## Integration with Web Player

The web player needs to be modified to:

1. Detect if extension is available
2. If not (iOS Safari), use backend API instead
3. Store session ID from backend
4. Make API calls to backend instead of extension

Example bridge implementation:

```typescript
class BackendBridge {
  constructor(private apiUrl: string, private sessionId: string) {}
  
  async search(query: string) {
    const response = await fetch(`${this.apiUrl}/api/youtube/search?query=${encodeURIComponent(query)}&sessionId=${this.sessionId}`);
    return response.json();
  }
}
```

## Deployment

### Vercel (Recommended)

1. Install Vercel CLI: `npm i -g vercel`
2. Run: `vercel`
3. Follow the prompts

### Railway

1. Install Railway CLI: `npm i -g railway`
2. Run: `railway login`
3. Run: `railway up`

### Render

1. Push code to GitHub
2. Connect repository to Render
3. Deploy as web service

## Security Notes

- In production, use Redis or a database for session storage
- Use HTTPS in production
- Set strong SESSION_SECRET
- Implement rate limiting
- Add input validation
- Consider implementing proper OAuth flow instead of manual cookie extraction

## Limitations

- Currently uses manual cookie extraction (users must copy cookies)
- In production, implement proper OAuth flow
- Session storage is in-memory (use Redis in production)
- No rate limiting (add in production)

## Future Improvements

- [ ] Implement proper OAuth 2.0 flow for YouTube Music
- [ ] Add Redis for session storage
- [ ] Add rate limiting
- [ ] Add request logging
- [ ] Implement lyrics fetching
- [ ] Add Spotify API proxy
- [ ] Add Last.fm integration
