import { Router, Request, Response } from 'express';
import fetch from 'node-fetch';
import { sessionStore } from '../storage/sessions.js';
import { cookiesToString } from '../middleware/youtube-sign.js';

const router = Router();

/**
 * GET /api/stream
 * Proxy audio stream from googlevideo.com
 * Adds proper headers to bypass CORS and origin checks
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const { url, sessionId } = req.query;
    
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'URL parameter required' });
    }

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(401).json({ error: 'Session ID required' });
    }

    const session = sessionStore.get(sessionId);
    if (!session) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    // Validate URL is from googlevideo.com
    const urlObj = new URL(url);
    if (!urlObj.hostname.endsWith('googlevideo.com')) {
      return res.status(400).json({ error: 'Invalid URL - only googlevideo.com allowed' });
    }

    // Fetch from googlevideo.com with proper headers
    const response = await fetch(url, {
      headers: {
        'Origin': 'https://www.youtube.com',
        'Referer': 'https://www.youtube.com/',
        'Cookie': cookiesToString(session.cookies),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: 'Failed to fetch stream' });
    }

    // Set CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET');
    res.setHeader('Access-Control-Allow-Headers', '*');

    // Copy content type and other headers
    const contentType = response.headers.get('content-type');
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }

    // Pipe the stream
    response.body?.pipe(res);

  } catch (error) {
    console.error('Stream error:', error);
    res.status(500).json({ error: 'Stream failed' });
  }
});

/**
 * OPTIONS /api/stream
 * Handle CORS preflight
 */
router.options('/', (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.sendStatus(204);
});

export default router;
