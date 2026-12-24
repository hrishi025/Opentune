// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';

const key = 'a'.repeat(43);

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', `${location.pathname}#/`);
  vi.resetModules();
});

it('stores a valid phone relay from the QR link and removes its key from the address bar', async () => {
  const relayUrl = 'https://my-phone-relay.trycloudflare.com';
  history.replaceState(null, '', `${location.pathname}#/?relay=${encodeURIComponent(relayUrl)}&relayKey=${key}`);

  const { getSafariRelayConfig, withSafariRelayKey } = await import('./safariRelayConfig');
  const relay = getSafariRelayConfig();

  expect(relay).toEqual({ apiUrl: relayUrl, accessKey: key, usingPhone: true });
  expect(localStorage.getItem('opentune:safari:relay-url')).toBe(relayUrl);
  expect(localStorage.getItem('opentune:safari:relay-key')).toBe(key);
  expect(location.search).toBe('');
  expect(location.hash).toBe('#/');
  expect(withSafariRelayKey().get('X-NepTune-Relay-Key')).toBe(key);
});

it('uses the stored phone relay on later visits', async () => {
  localStorage.setItem('opentune:safari:relay-url', 'https://my-phone-relay.trycloudflare.com');
  localStorage.setItem('opentune:safari:relay-key', key);

  const { getSafariRelayConfig } = await import('./safariRelayConfig');

  expect(getSafariRelayConfig()).toEqual({
    apiUrl: 'https://my-phone-relay.trycloudflare.com',
    accessKey: key,
    usingPhone: true,
  });
});

it('imports a shared Android relay link into the current app storage', async () => {
  const relayUrl = 'https://my-phone-relay.trycloudflare.com';
  const shareLink = `${location.origin}/player/#/?relay=${encodeURIComponent(relayUrl)}&relayKey=${key}`;
  const { getSafariRelayConfig, importSafariRelayLink } = await import('./safariRelayConfig');

  expect(importSafariRelayLink(shareLink)).toBe(true);
  expect(getSafariRelayConfig()).toEqual({ apiUrl: relayUrl, accessKey: key, usingPhone: true });
  expect(localStorage.getItem('opentune:safari:relay-url')).toBe(relayUrl);
  expect(localStorage.getItem('opentune:safari:relay-key')).toBe(key);
});

it('rejects a non-HTTPS, non-Cloudflare, malformed, or incomplete relay link', async () => {
  history.replaceState(
    null,
    '',
    `${location.pathname}#/?relay=${encodeURIComponent('http://127.0.0.1:8080')}&relayKey=short`,
  );

  const { getSafariRelayConfig } = await import('./safariRelayConfig');

  expect(getSafariRelayConfig().usingPhone).toBe(false);
  expect(localStorage.getItem('opentune:safari:relay-url')).toBeNull();
});
