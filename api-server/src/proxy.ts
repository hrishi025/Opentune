import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { NextFunction, Request as ExpressRequest, Response as ExpressResponse } from 'express';

const YOUTUBE_ORIGINS = new Set(['https://music.youtube.com', 'https://www.youtube.com', 'https://youtube.com']);
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const IDENTITY_HEADERS = new Set([
  'cookie',
  'origin',
  'referer',
  'x-origin',
  'x-goog-authuser',
  'x-goog-pageid',
  'x-youtube-identity-token',
]);
const YOUTUBE_REQUEST_HEADERS = new Set([
  'accept',
  'accept-language',
  'content-language',
  'content-type',
  'user-agent',
  'x-goog-api-key',
  'x-goog-api-format-version',
  'x-goog-visitor-id',
  'x-youtube-client-name',
  'x-youtube-client-version',
  'x-user-agent',
]);
const BEARER_TOKEN = /^Bearer [A-Za-z0-9._~+/-]+=*$/;
const TV_USER_AGENT = 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version';
const OAUTH_PATHS = new Set(['/o/oauth2/device/code', '/o/oauth2/token', '/o/oauth2/revoke']);
const STREAM_REQUEST_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'range', 'user-agent']);
const RESPONSE_HEADERS = [
  'accept-ranges',
  'cache-control',
  'content-length',
  'content-range',
  'content-type',
  'etag',
  'last-modified',
] as const;
const DEFAULT_ORIGINS = ['https://hrishi025.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'];

function configuredOrigins(): Set<string> {
  const value = process.env.ALLOWED_ORIGINS;
  return new Set((value ? value.split(',') : DEFAULT_ORIGINS).map((origin) => origin.trim()).filter(Boolean));
}

export function allowedOrigin(origin: string): boolean {
  return configuredOrigins().has(origin);
}

export function youtubeTarget(value: string): URL | null {
  try {
    const target = new URL(value);
    if (target.protocol !== 'https:' || !YOUTUBE_ORIGINS.has(target.origin) || target.username || target.password || target.port) {
      return null;
    }
    const allowedPath =
      target.pathname.startsWith('/youtubei/') ||
      target.pathname === '/sw.js_data' ||
      target.pathname === '/iframe_api' ||
      target.pathname.startsWith('/s/player/') ||
      target.pathname.startsWith('/api/jnn/');
    const tvSignInPath =
      target.origin === 'https://www.youtube.com' &&
      (OAUTH_PATHS.has(target.pathname) || target.pathname === '/tv' || target.pathname.startsWith('/s/_/kabuki/'));
    return allowedPath || tvSignInPath ? target : null;
  } catch {
    return null;
  }
}

export function googleVideoTarget(value: string): URL | null {
  try {
    const target = new URL(value);
    const hostname = target.hostname.toLowerCase();
    const validHost = hostname === 'googlevideo.com' || hostname.endsWith('.googlevideo.com');
    if (target.protocol !== 'https:' || !validHost || target.username || target.password || target.port) return null;
    return target;
  } catch {
    return null;
  }
}

function requestBody(request: ExpressRequest): Buffer | undefined {
  return Buffer.isBuffer(request.body) && request.body.length > 0 ? request.body : undefined;
}

function methodAllowed(request: ExpressRequest): boolean {
  return request.method === 'GET' || request.method === 'POST' || request.method === 'HEAD';
}

function forwardedHeaders(request: ExpressRequest, target: URL, stream: boolean): Headers {
  const headers = new Headers();
  const allowed = stream ? STREAM_REQUEST_HEADERS : YOUTUBE_REQUEST_HEADERS;
  for (const [name, rawValue] of Object.entries(request.headers)) {
    const key = name.toLowerCase();
    const value = Array.isArray(rawValue) ? rawValue.join(', ') : rawValue;
    if (!value || IDENTITY_HEADERS.has(key)) continue;
    if (key === 'authorization') {
      if (!stream && target.pathname.startsWith('/youtubei/') && BEARER_TOKEN.test(value)) headers.set(key, value);
      continue;
    }
    if (allowed.has(key) || (stream && (key.startsWith('x-goog-') || key.startsWith('x-youtube-') || key === 'x-user-agent'))) {
      headers.set(key, value);
    }
  }

  headers.set('accept-encoding', 'identity');
  if (stream) {
    if (target.searchParams.get('c') !== 'VISIONOS') {
      headers.set('origin', 'https://www.youtube.com');
      headers.set('referer', 'https://www.youtube.com/');
    }
  } else if (target.pathname.startsWith('/youtubei/')) {
    headers.set('origin', target.origin);
    headers.set('referer', `${target.origin}/`);
    headers.set('x-origin', target.origin);
  } else if (target.pathname === '/tv' || target.pathname.startsWith('/s/_/kabuki/')) {
    headers.set('user-agent', TV_USER_AGENT);
    headers.set('referer', 'https://www.youtube.com/tv');
  } else if (target.pathname.startsWith('/api/jnn/')) {
    headers.set('origin', 'https://www.youtube.com');
    headers.set('referer', 'https://www.youtube.com/');
  }
  return headers;
}

async function fetchWithSafeRedirects(
  target: URL,
  init: RequestInit,
  validate: (url: string) => URL | null,
): Promise<globalThis.Response> {
  let current = target;
  let method = init.method ?? 'GET';
  let body = init.body;

  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetch(current, { ...init, method, body, redirect: 'manual' });
    if (!REDIRECT_CODES.has(response.status)) return response;

    const location = response.headers.get('location');
    if (!location) return response;
    const next = validate(new URL(location, current).toString());
    await response.body?.cancel();
    if (!next) throw new Error('Upstream redirect was outside the permitted YouTube media hosts');
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
      method = 'GET';
      body = undefined;
    }
    current = next;
  }

  throw new Error('Too many upstream redirects');
}

function targetFromQuery(request: ExpressRequest): string | null {
  const value = request.query.url;
  return typeof value === 'string' ? value : null;
}

function rejectNoOrigin(request: ExpressRequest, response: ExpressResponse): boolean {
  const origin = request.get('origin');
  if (origin && allowedOrigin(origin)) return false;
  response.status(403).json({ error: 'This proxy only accepts requests from the configured web player' });
  return true;
}

function copyResponseHeaders(upstream: globalThis.Response, response: ExpressResponse): void {
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) response.setHeader(name, value);
  }
}

async function pipeResponse(upstream: globalThis.Response, response: ExpressResponse): Promise<void> {
  response.status(upstream.status);
  copyResponseHeaders(upstream, response);
  if (!upstream.body || upstream.status === 204 || upstream.status === 304) {
    response.end();
    return;
  }
  await pipeline(Readable.fromWeb(upstream.body as never), response);
}

function attachAbort(
  request: ExpressRequest,
  response: ExpressResponse,
): { signal: AbortSignal; abort: () => void; dispose: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  request.once('aborted', abort);
  response.once('close', () => {
    if (!response.writableEnded) abort();
  });
  return {
    signal: controller.signal,
    abort,
    dispose: () => request.removeListener('aborted', abort),
  };
}

export async function proxyYouTube(request: ExpressRequest, response: ExpressResponse, _next: NextFunction): Promise<void> {
  if (rejectNoOrigin(request, response)) return;
  if (!methodAllowed(request)) {
    response.status(405).json({ error: 'Only GET, POST, and HEAD are supported' });
    return;
  }
  const rawTarget = targetFromQuery(request);
  const target = rawTarget ? youtubeTarget(rawTarget) : null;
  if (!target) {
    response.status(400).json({ error: 'The URL is not an allowed YouTube API or bootstrap endpoint' });
    return;
  }

  const abort = attachAbort(request, response);
  const timeout = setTimeout(abort.abort, 25_000);
  try {
    const upstream = await fetchWithSafeRedirects(
      target,
      {
        method: request.method,
        headers: forwardedHeaders(request, target, false),
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : (requestBody(request) as unknown as BodyInit | undefined),
        signal: abort.signal,
      },
      youtubeTarget,
    );
    clearTimeout(timeout);
    await pipeResponse(upstream, response);
  } catch (error) {
    clearTimeout(timeout);
    if (!response.headersSent) response.status(502).json({ error: 'YouTube did not accept the anonymous request' });
    console.warn('YouTube API proxy failed:', error instanceof Error ? error.message : 'unknown error');
  } finally {
    clearTimeout(timeout);
    abort.dispose();
  }
}

export async function proxyGoogleVideo(request: ExpressRequest, response: ExpressResponse, _next: NextFunction): Promise<void> {
  if (rejectNoOrigin(request, response)) return;
  if (!methodAllowed(request)) {
    response.status(405).json({ error: 'Only GET, POST, and HEAD are supported' });
    return;
  }
  const rawTarget = targetFromQuery(request);
  const target = rawTarget ? googleVideoTarget(rawTarget) : null;
  if (!target) {
    response.status(400).json({ error: 'The URL is not an allowed Google video stream' });
    return;
  }

  const abort = attachAbort(request, response);
  const timeout = setTimeout(abort.abort, 25_000);
  try {
    const upstream = await fetchWithSafeRedirects(
      target,
      {
        method: request.method,
        headers: forwardedHeaders(request, target, true),
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : (requestBody(request) as unknown as BodyInit | undefined),
        signal: abort.signal,
      },
      googleVideoTarget,
    );
    clearTimeout(timeout);
    await pipeResponse(upstream, response);
  } catch (error) {
    clearTimeout(timeout);
    if (!response.headersSent) response.status(502).json({ error: 'Google video stream proxy failed' });
    console.warn('Google video proxy failed:', error instanceof Error ? error.message : 'unknown error');
  } finally {
    clearTimeout(timeout);
    abort.dispose();
  }
}
