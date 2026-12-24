import { YtCookies } from '../middleware/youtube-sign.js';

/**
 * Session storage for YouTube Music cookies
 * In production, this should be replaced with Redis or a database
 */

interface UserSession {
  sessionId: string;
  cookies: YtCookies;
  createdAt: number;
  lastUsed: number;
  identity: {
    authUser: string;
    pageId: string | null;
  };
}

class SessionStore {
  private sessions: Map<string, UserSession> = new Map();
  private readonly SESSION_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

  create(sessionId: string, cookies: YtCookies, identity: UserSession['identity']): void {
    this.sessions.set(sessionId, {
      sessionId,
      cookies,
      identity,
      createdAt: Date.now(),
      lastUsed: Date.now(),
    });
  }

  get(sessionId: string): UserSession | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    // Check if session expired
    if (Date.now() - session.lastUsed > this.SESSION_TTL) {
      this.sessions.delete(sessionId);
      return null;
    }

    // Update last used time
    session.lastUsed = Date.now();
    return session;
  }

  update(sessionId: string, cookies: YtCookies): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    session.cookies = cookies;
    session.lastUsed = Date.now();
    return true;
  }

  delete(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  // Clean up expired sessions
  cleanup(): void {
    const now = Date.now();
    for (const [sessionId, session] of this.sessions.entries()) {
      if (now - session.lastUsed > this.SESSION_TTL) {
        this.sessions.delete(sessionId);
      }
    }
  }
}

// Export singleton instance
export const sessionStore = new SessionStore();

// Run cleanup every hour
if (typeof setInterval !== 'undefined') {
  setInterval(() => sessionStore.cleanup(), 60 * 60 * 1000);
}
