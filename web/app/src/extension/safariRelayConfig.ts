import { config } from '@/config';

const RELAY_URL_KEY = 'opentune:safari:relay-url';
const RELAY_ACCESS_KEY = 'opentune:safari:relay-key';
const OLD_DEVICE_SIGN_IN_KEY = 'opentune:safari:youtube-oauth';
const ACCESS_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface SafariRelayConfig {
  apiUrl: string;
  accessKey: string | null;
  usingPhone: boolean;
}

let cached: SafariRelayConfig | null = null;

function normalizeRelayUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== 'https:' ||
      !/^[a-z0-9-]+\.trycloudflare\.com$/i.test(url.hostname) ||
      url.port ||
      url.username ||
      url.password ||
      (url.pathname !== '' && url.pathname !== '/') ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function save(relayUrl: string, accessKey: string): boolean {
  try {
    localStorage.setItem(RELAY_URL_KEY, relayUrl);
    localStorage.setItem(RELAY_ACCESS_KEY, accessKey);
    return true;
  } catch {
    return false;
  }
}

function parseRelayLink(value: string): SafariRelayConfig | null {
  let link: URL;
  try {
    link = new URL(value.trim());
  } catch {
    return null;
  }

  const searchParams = link.searchParams;
  const hash = link.hash;
  const hashQueryAt = hash.indexOf('?');
  const hashParams = new URLSearchParams(hashQueryAt < 0 ? '' : hash.slice(hashQueryAt + 1));
  const params = searchParams.has('relay') || searchParams.has('relayKey') ? searchParams : hashParams;
  const rawUrl = params.get('relay');
  const accessKey = params.get('relayKey');
  if (!rawUrl || !accessKey) return null;

  const apiUrl = normalizeRelayUrl(rawUrl);
  if (!apiUrl || !ACCESS_KEY_PATTERN.test(accessKey)) return null;

  return { apiUrl, accessKey, usingPhone: true };
}

function fromLink(): SafariRelayConfig | null {
  if (typeof window === 'undefined') return null;
  const relay = parseRelayLink(window.location.href);
  if (!relay?.accessKey) return null;

  save(relay.apiUrl, relay.accessKey);
  const searchParams = new URLSearchParams(window.location.search);
  const hash = window.location.hash;
  const hashQueryAt = hash.indexOf('?');
  const hashPath = hashQueryAt < 0 ? hash : hash.slice(0, hashQueryAt);
  const hashParams = new URLSearchParams(hashQueryAt < 0 ? '' : hash.slice(hashQueryAt + 1));
  searchParams.delete('relay');
  searchParams.delete('relayKey');
  hashParams.delete('relay');
  hashParams.delete('relayKey');
  const search = searchParams.toString();
  const hashQuery = hashParams.toString();
  const cleanHash = `${hashPath}${hashQuery ? `?${hashQuery}` : ''}`;
  const cleanUrl = `${window.location.pathname}${search ? `?${search}` : ''}${cleanHash}`;
  window.history.replaceState(window.history.state, '', cleanUrl);
  return relay;
}

function fromStorage(): SafariRelayConfig | null {
  try {
    const apiUrl = normalizeRelayUrl(localStorage.getItem(RELAY_URL_KEY) ?? '');
    const accessKey = localStorage.getItem(RELAY_ACCESS_KEY);
    if (!apiUrl || !accessKey || !ACCESS_KEY_PATTERN.test(accessKey)) return null;
    return { apiUrl, accessKey, usingPhone: true };
  } catch {
    return null;
  }
}

/** A QR link from NepTune Relay overrides and persists the user's previous Safari relay. */
export function getSafariRelayConfig(): SafariRelayConfig {
  if (cached) return cached;
  try {
    // Device sign-in could not play through the cloud proxy; don't leave its unused refresh token behind.
    localStorage.removeItem(OLD_DEVICE_SIGN_IN_KEY);
  } catch {
    // Storage can be unavailable in private browsing.
  }
  cached = fromLink() ?? fromStorage() ?? {
    apiUrl: config.safariApiUrl,
    accessKey: null,
    usingPhone: false,
  };
  return cached;
}

/** Imports and persists a shared Android relay link in this browser or Home Screen app. */
export function importSafariRelayLink(value: string): boolean {
  const relay = parseRelayLink(value);
  if (!relay?.accessKey || !save(relay.apiUrl, relay.accessKey)) return false;
  cached = relay;
  return true;
}

export function safariRelayProxyUrl(path: '/api/proxy/youtube' | '/api/proxy/googlevideo', target: string): URL {
  const relay = getSafariRelayConfig();
  const proxy = new URL(path, relay.apiUrl);
  proxy.searchParams.set('url', target);
  return proxy;
}

export function withSafariRelayKey(headers?: HeadersInit): Headers {
  const result = new Headers(headers);
  const accessKey = getSafariRelayConfig().accessKey;
  if (accessKey) result.set('X-NepTune-Relay-Key', accessKey);
  return result;
}
