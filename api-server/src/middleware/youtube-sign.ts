import CryptoJS from 'crypto-js';

/**
 * YouTube Music authentication and request signing
 * Based on the extension's ytAuthCore.ts implementation
 */

export interface YtCookies {
  SAPISID?: string;
  '__Secure-3PAPISID'?: string;
  '__Secure-1PAPISID'?: string;
  SID?: string;
  '__Secure-1PSID'?: string;
  '__Secure-3PSID'?: string;
}

export interface YtIdentity {
  authUser: string;
  pageId: string | null;
}

/**
 * Compute SHA-1 hash of text
 */
async function sha1Hex(text: string): Promise<string> {
  const hash = CryptoJS.SHA1(text);
  return hash.toString(CryptoJS.enc.Hex);
}

/**
 * Generate the Authorization header value for YouTube Music requests
 * Format: <scheme> <timestamp>_<sha1(timestamp + " " + cookie + " " + origin)>
 */
export async function sapisidHashes(cookies: YtCookies, origin: string): Promise<string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const first = cookies.SAPISID || cookies['__Secure-3PAPISID'];
  
  const schemes: [string, string | undefined][] = [
    ['SAPISIDHASH', first],
    ['SAPISID1PHASH', cookies['__Secure-1PAPISID']],
    ['SAPISID3PHASH', cookies['__Secure-3PAPISID']],
  ];
  
  const parts: string[] = [];
  for (const [scheme, secret] of schemes) {
    if (secret) {
      const signature = await sha1Hex(`${timestamp} ${secret} ${origin}`);
      parts.push(`${scheme} ${timestamp}_${signature}`);
    }
  }
  
  return parts.join(' ');
}

/**
 * Check if user has valid YouTube session cookies
 */
export function hasValidSession(cookies: YtCookies): boolean {
  return !!(cookies.SAPISID || cookies['__Secure-3PAPISID'] || cookies['__Secure-1PAPISID']);
}

/**
 * Parse cookie string into object
 */
export function parseCookieString(cookieString: string): YtCookies {
  const cookies: YtCookies = {};
  cookieString.split(';').forEach(cookie => {
    const [name, value] = cookie.trim().split('=');
    if (name && value) {
      cookies[name] = value;
    }
  });
  return cookies;
}

/**
 * Convert cookies object back to string
 */
export function cookiesToString(cookies: YtCookies): string {
  return Object.entries(cookies)
    .filter(([_, value]) => value !== undefined)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}
