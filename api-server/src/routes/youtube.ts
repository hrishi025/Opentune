import { Router, Request, Response } from 'express';
import fetch from 'node-fetch';
import { sapisidHashes, parseCookieString, cookiesToString, hasValidSession, type YtIdentity } from '../middleware/youtube-sign.js';
import { sessionStore } from '../storage/sessions.js';

const router = Router();
const MUSIC_ORIGIN = 'https://music.youtube.com';

/**
 * Helper to make signed YouTube Music requests
 */
async function signedFetch(
  url: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: any;
  },
  cookies: Record<string, string>,
  identity: YtIdentity
): Promise<Response> {
  const origin = new URL(url).origin;
  
  // Generate authorization header
  const authHeader = await sapisidHashes(cookies, origin);
  
  const headers = {
    ...options.headers,
    'Authorization': authHeader,
    'X-Goog-AuthUser': identity.authUser,
    'X-Origin': origin,
    'Origin': origin,
    'Referer': `${origin}/`,
    'Cookie': cookiesToString(cookies),
    'Content-Type': 'application/json',
    'X-Youtube-Client-Name': '67',
    'X-Youtube-Client-Version': '1.20251006.03.00',
  };

  if (identity.pageId) {
    headers['X-Goog-PageId'] = identity.pageId;
  }

  const response = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  return response;
}

/**
 * GET /api/youtube/search
 * Search YouTube Music
 */
router.get('/search', async (req: Request, res: Response) => {
  try {
    const { query, sessionId } = req.query;
    
    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(401).json({ error: 'Session ID required' });
    }

    const session = sessionStore.get(sessionId);
    if (!session) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    if (!hasValidSession(session.cookies)) {
      return res.status(401).json({ error: 'Not signed in to YouTube' });
    }

    if (!query || typeof query !== 'string') {
      return res.status(400).json({ error: 'Query parameter required' });
    }

    const response = await signedFetch(
      `${MUSIC_ORIGIN}/youtubei/v1/search?prettyPrint=false`,
      {
        method: 'POST',
        body: {
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20251006.03.00',
              hl: 'en',
              gl: 'US'
            },
            user: {}
          },
          query: query
        }
      },
      session.cookies,
      session.identity
    );

    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ error: 'Search failed' });
  }
});

/**
 * GET /api/youtube/video/:videoId
 * Get video details
 */
router.get('/video/:videoId', async (req: Request, res: Response) => {
  try {
    const { videoId } = req.params;
    const { sessionId } = req.query;

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(401).json({ error: 'Session ID required' });
    }

    const session = sessionStore.get(sessionId);
    if (!session) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const response = await signedFetch(
      `${MUSIC_ORIGIN}/youtubei/v1/player?prettyPrint=false`,
      {
        method: 'POST',
        body: {
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20251006.03.00',
              hl: 'en',
              gl: 'US'
            },
            user: {}
          },
          videoId: videoId
        }
      },
      session.cookies,
      session.identity
    );

    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error('Video details error:', error);
    res.status(500).json({ error: 'Failed to get video details' });
  }
});

/**
 * GET /api/youtube/auth/status
 * Check authentication status
 */
router.get('/auth/status', async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.query;

    if (!sessionId || typeof sessionId !== 'string') {
      return res.json({ signedIn: false, reason: 'No session' });
    }

    const session = sessionStore.get(sessionId);
    if (!session) {
      return res.json({ signedIn: false, reason: 'Invalid session' });
    }

    const isValid = hasValidSession(session.cookies);
    res.json({
      signedIn: isValid,
      authUser: session.identity.authUser,
      createdAt: session.createdAt
    });
  } catch (error) {
    console.error('Auth status error:', error);
    res.status(500).json({ error: 'Failed to check auth status' });
  }
});

export default router;
