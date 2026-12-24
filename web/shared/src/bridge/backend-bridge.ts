import {
  BRIDGE_CHANNEL,
  BRIDGE_PROTOCOL,
  type Bridge,
  type BridgeEvent,
  type BridgeMethod,
  type ParamsOf,
  type ResultOf,
} from './protocol';

/**
 * Backend API bridge for browsers that can't install extensions (iOS Safari).
 * Communicates with the backend server instead of a browser extension.
 */

export interface BackendBridgeOptions {
  /** Backend API URL (e.g., https://your-api.com) */
  apiUrl: string;
  /** User session ID from backend */
  sessionId: string;
}

export class BackendBridge implements Bridge {
  readonly transport = 'native' as const; // Use 'native' to match desktop app pattern
  
  constructor(private options: BackendBridgeOptions) {}
  
  async call<M extends BridgeMethod>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>> {
    const { apiUrl, sessionId } = this.options;
    
    try {
      // Map bridge methods to backend API endpoints
      switch (method) {
        case 'ping':
          return { capabilities: ['yt', 'yt.auth'] } as ResultOf<M>;
        
        case 'yt.search':
          return await this.callBackend('/api/youtube/search', { query: params.query, sessionId });
        
        case 'yt.getVideo':
          return await this.callBackend('/api/youtube/video/' + params.videoId, { sessionId });
        
        case 'yt.auth.state':
          return await this.callBackend('/api/youtube/auth/status', { sessionId });
        
        case 'yt.auth.connect':
          // For connect, we just return success if session exists
          return await this.callBackend('/api/youtube/auth/status', { sessionId });
        
        case 'yt.auth.disconnect':
          // This would be a DELETE /api/auth/session/:sessionId
          await fetch(`${apiUrl}/api/auth/session/${sessionId}`, { method: 'DELETE' });
          return {} as ResultOf<M>;
        
        default:
          console.warn(`Backend bridge: method ${method} not implemented`);
          throw new Error(`Method ${method} not implemented in backend bridge`);
      }
    } catch (error) {
      console.error(`Backend bridge error for ${method}:`, error);
      throw error;
    }
  }
  
  subscribe(listener: (event: BridgeEvent) => void): () => void {
    // For now, backend doesn't push events
    // Could implement polling or WebSocket in the future
    return () => {};
  }
  
  private async callBackend(endpoint: string, params: Record<string, any>): Promise<any> {
    const { apiUrl } = this.options;
    const url = new URL(endpoint, apiUrl);
    
    // Add query params
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        url.searchParams.append(key, String(value));
      }
    });
    
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(error.error || `Backend error: ${response.status}`);
    }
    
    return response.json();
  }
}

/**
 * Detect if we should use backend bridge (no extension available + iOS Safari or explicit flag)
 */
export function shouldUseBackendBridge(): boolean {
  // Check if extension is available
  const hasChrome = typeof (globalThis as any).chrome?.runtime?.sendMessage === 'function';
  const hasNative = typeof (globalThis as any)[(import('./client').NATIVE_BRIDGE_GLOBAL)]?.request === 'function';
  
  // Use backend if no extension and on iOS Safari
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(globalThis as any).MSStream;
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  
  // Check for explicit flag in URL (for testing)
  const urlParams = new URLSearchParams(window.location.search);
  const useBackend = urlParams.has('useBackend');
  
  return (!hasChrome && !hasNative && (isIOS || useBackend));
}

/**
 * Get session ID from localStorage or URL param
 */
export function getSessionId(): string | null {
  // Check URL param first
  const urlParams = new URLSearchParams(window.location.search);
  const sessionId = urlParams.get('sessionId');
  if (sessionId) return sessionId;
  
  // Check localStorage
  const stored = localStorage.getItem('opentune_sessionId');
  if (stored) return stored;
  
  return null;
}

/**
 * Save session ID to localStorage
 */
export function saveSessionId(sessionId: string): void {
  localStorage.setItem('opentune_sessionId', sessionId);
}

/**
 * Get backend API URL from environment or default
 */
export function getBackendApiUrl(): string {
  // Check for environment variable (set during build)
  if (typeof process !== 'undefined' && process.env?.OPENTUNE_API_URL) {
    return process.env.OPENTUNE_API_URL;
  }
  
  // Check URL param
  const urlParams = new URLSearchParams(window.location.search);
  const apiUrl = urlParams.get('apiUrl');
  if (apiUrl) return apiUrl;
  
  // Default to localhost for development
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'http://localhost:3001';
  }
  
  // Production URL - DEPLOY YOUR BACKEND and update this URL
  // After deploying to Vercel/Railway/Render, replace this with your URL
  // Example: return 'https://your-backend.vercel.app';
  return 'https://api-server-five-gamma.vercel.app';
}
