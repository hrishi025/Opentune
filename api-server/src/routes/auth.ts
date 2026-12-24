import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { sessionStore } from '../storage/sessions.js';
import { type YtCookies } from '../middleware/youtube-sign.js';

const router = Router();

/**
 * Generate a random session ID
 */
function generateSessionId(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * POST /api/auth/session
 * Create a new session
 */
router.post('/session', (req: Request, res: Response) => {
  const sessionId = generateSessionId();
  
  // Create empty session - user will sign in later
  sessionStore.create(sessionId, {}, { authUser: '0', pageId: null });
  
  res.json({ sessionId });
});

/**
 * POST /api/auth/youtube/cookies
 * Store YouTube cookies (after user signs in)
 * This is a simplified version - in production, you'd use OAuth
 */
router.post('/youtube/cookies', (req: Request, res: Response) => {
  try {
    const { sessionId, cookies, authUser } = req.body;
    
    if (!sessionId || !cookies) {
      return res.status(400).json({ error: 'sessionId and cookies required' });
    }

    const session = sessionStore.get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // Update session with cookies
    sessionStore.update(sessionId, cookies);
    
    // Update identity if provided
    if (authUser) {
      session.identity.authUser = authUser;
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Cookie storage error:', error);
    res.status(500).json({ error: 'Failed to store cookies' });
  }
});

/**
 * DELETE /api/auth/session/:sessionId
 * Delete a session (sign out)
 */
router.delete('/session/:sessionId', (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const deleted = sessionStore.delete(sessionId);
    
    res.json({ success: deleted });
  } catch (error) {
    console.error('Session deletion error:', error);
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

/**
 * GET /api/auth/signin-url
 * Get YouTube Music sign-in URL
 * In production, this would be an OAuth flow
 * For now, this returns instructions for manual cookie extraction
 */
router.get('/signin-url', (req: Request, res: Response) => {
  res.json({
    message: 'YouTube Music sign-in',
    instructions: [
      '1. Open https://music.youtube.com in a new tab',
      '2. Sign in to your Google account',
      '3. Open browser DevTools (F12)',
      '4. Go to Application > Cookies > https://music.youtube.com',
      '5. Copy these cookies: SAPISID, SID, __Secure-3PSID, __Secure-3PAPISID',
      '6. POST them to /api/auth/youtube/cookies with your sessionId'
    ],
    // Alternative: In production, implement OAuth flow here
    oauthUrl: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=...'
  });
});

export default router;
