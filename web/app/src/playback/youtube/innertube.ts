import type { Innertube, Types } from 'youtubei.js/web';
import type { YtFetchParams } from '@opentune/shared/bridge';
import { getBridge } from '@/extension/bridge';
import { ensureYtAuth, identityOf, noteMusicIdentity } from '@/extension/useYtAuth';
import { config } from '@/config';
import { loadSafariCredentials, saveSafariCredentials, type SafariYtCredentials } from '@/extension/safariYtAuth';
import { onSessionChanged } from './resolver';
import { trackLog } from '../trackLog';

/**
 * The page's YouTube.js instance, created on first use (YouTube.js is large,
 * prompt §3). All of its requests leave from the browser itself; the
 * extension's declarativeNetRequest rules supply the YouTube headers
 * (web/extension/lib/rules.ts).
 */
let instance: Promise<Innertube> | null = null;

export function getInnertube(): Promise<Innertube> {
  instance ??= create().catch((error: unknown) => {
    instance = null;
    throw error;
  });
  return instance;
}

/**
 * A second instance for signed-in requests (prompt §5.3). Its InnerTube calls
 * go through the extension (`yt.fetch` with `auth`), which adds the user's
 * session; everything else (the session bootstrap, the player script) loads
 * like the anonymous instance's. The page never holds a cookie, so YouTube.js
 * is told it is signed in rather than given one.
 */
let signedInstance: Promise<Innertube> | null = null;

export function getSignedInnertube(): Promise<Innertube> {
  signedInstance ??= create(signedFetch).then(
    (yt) => {
      // Lifts YouTube.js's "must be signed in" checks (library pages). With
      // no cookie and no OAuth token it adds no credentials of its own.
      yt.session.logged_in = true;
      return yt;
    },
    (error: unknown) => {
      signedInstance = null;
      throw error;
    },
  );
  return signedInstance;
}

/** The instance browse requests should use: signed in when the user is, anonymous otherwise. */
export async function getMusicClient(): Promise<Innertube> {
  const auth = await ensureYtAuth().catch(() => null);
  // A failed auth read browses anonymously, and says so, so the answer that
  // does come later reloads what was read meanwhile (useYtAuth.adopt).
  noteMusicIdentity(auth ? identityOf(auth) : 'anonymous');
  return auth?.signedIn ? getSignedInnertube() : getInnertube();
}

/**
 * Safari guest mode's signed-in instance: YouTube.js's TV device sign-in, its token kept in
 * this browser (extension/safariYtAuth.ts). Only the player asks through it, as the TV client.
 */
let safariSigned: Promise<Innertube> | null = null;

function keepCredentials(yt: Innertube, credentials: SafariYtCredentials) {
  // The client id and secret come with them, so a refresh needn't fetch the TV page again.
  saveSafariCredentials({ ...credentials, client: yt.session.oauth.client_id });
}

export function getSafariSignedInnertube(): Promise<Innertube> {
  safariSigned ??= (async () => {
    const credentials = loadSafariCredentials();
    if (!credentials) throw new Error('Sign in with YouTube first');
    const yt = await create();
    yt.session.on('update-credentials', ({ credentials }) => keepCredentials(yt, credentials as unknown as SafariYtCredentials));
    await yt.session.signIn(credentials as never);
    return yt;
  })().catch((error: unknown) => {
    safariSigned = null;
    throw error;
  });
  return safariSigned;
}

/** Starts the device sign-in; [onCode] gets the code to enter at the URL. Resolves once the user has approved it. */
export async function startSafariSignIn(onCode: (userCode: string, verificationUrl: string) => void): Promise<void> {
  const yt = await create();
  yt.session.on('auth-pending', (data) => onCode(data.user_code, data.verification_url));
  yt.session.on('auth', ({ credentials }) => keepCredentials(yt, credentials as unknown as SafariYtCredentials));
  yt.session.on('update-credentials', ({ credentials }) => keepCredentials(yt, credentials as unknown as SafariYtCredentials));
  await yt.session.signIn();
  safariSigned = Promise.resolve(yt);
  onSessionChanged();
}

/** Forgets the signed-in instance, revoking its token where YouTube still accepts the request. */
export async function resetSafariSignIn(): Promise<void> {
  const signed = safariSigned;
  safariSigned = null;
  onSessionChanged();
  await signed?.then((yt) => yt.session.signOut()).catch(() => undefined);
}

const YOUTUBE_HOSTS = new Set(['music.youtube.com', 'www.youtube.com', 'youtube.com']);

/** Headers a page may send without triggering a CORS preflight. */
const SAFELISTED = new Set(['accept', 'accept-language', 'content-language']);

/**
 * youtubei answers CORS preflights with 400 (measured; web/fixtures/README.md),
 * so InnerTube calls must be "simple" requests: a text/plain body and no
 * custom headers. youtubei parses the JSON body regardless of the declared
 * type, and everything the dropped headers carried (client name and version,
 * visitor data) is also in the body's `context.client`. Origin, Referer and
 * X-Origin are added by the extension's rule.
 */
async function simpleRequestFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : input.toString());

  if (!YOUTUBE_HOSTS.has(url.hostname) || url.pathname.startsWith('/api/jnn/')) {
    return fetch(input, init);
  }

  const method = init?.method ?? request?.method ?? 'GET';
  const source = new Headers(init?.headers ?? request?.headers);
  const headers = new Headers();
  const backend = getBridge()?.transport === 'backend';
  source.forEach((value, key) => {
    const name = key.toLowerCase();
    // The Safari proxy answers its own preflights, so the sign-in's JSON and Bearer token can go to it as they are.
    if (SAFELISTED.has(name) || (backend && (name === 'content-type' || (name === 'authorization' && value.startsWith('Bearer '))))) {
      headers.set(key, value);
    }
  });

  let body: BodyInit | null | undefined = init?.body;
  if (body === undefined && request && method !== 'GET' && method !== 'HEAD') {
    body = await request.text();
  }
  if (body != null && !(backend && headers.has('content-type'))) headers.set('Content-Type', 'text/plain;charset=UTF-8');

  if (backend) {
    const proxy = new URL('/api/proxy/youtube', config.safariApiUrl);
    proxy.searchParams.set('url', url.toString());
    return fetch(proxy, {
      method,
      headers,
      body: body ?? null,
      signal: init?.signal ?? request?.signal ?? null,
      credentials: 'omit',
    });
  }

  return fetch(url, {
    method,
    headers,
    body: body ?? null,
    signal: init?.signal ?? request?.signal ?? null,
    // Anonymous: the user's YouTube cookies never ride along on page requests.
    credentials: 'omit',
  });
}

function isInnertubeCall(url: URL): boolean {
  return (url.hostname === 'music.youtube.com' || url.hostname === 'www.youtube.com') && url.pathname.startsWith('/youtubei/');
}

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** InnerTube calls through the extension, signed as the chosen channel; the rest as simpleRequestFetch. */
const SIGNED_CALL_TIMEOUT_MS = 50_000;

/** What a signed InnerTube call sends the extension (`yt.fetch` with `auth`), which lib/validate.ts checks there. */
export async function signedBridgeParams(input: RequestInfo | URL, init?: RequestInit): Promise<YtFetchParams> {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : input.toString());
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase() as 'GET' | 'POST';
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? request?.headers).forEach((value, key) => (headers[key] = value));
  let body = init?.body ?? undefined;
  if (body === undefined && request && method !== 'GET') body = await request.text();
  if (body != null && typeof body !== 'string') body = await new Response(body).text();
  return { url: url.toString(), method, headers, ...(typeof body === 'string' && { body }), auth: true };
}

async function signedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : input.toString());
  if (!isInnertubeCall(url)) return simpleRequestFetch(input, init);

  const bridge = getBridge();
  if (!bridge) throw new Error('Signed-in requests need the NepTune extension');
  // The extension may first have to read the account (up to 20 s, lib/ytAuth.ts), then make the request (25 s).
  const response = await bridge.call('yt.fetch', await signedBridgeParams(input, init), {
    timeoutMs: SIGNED_CALL_TIMEOUT_MS,
    ...(init?.signal && { signal: init.signal }),
  });
  const payload = response.bodyEncoding === 'base64' ? decodeBase64(response.body) : response.body;
  return new Response(response.status === 204 || response.status === 304 ? null : payload, {
    status: response.status,
    headers: response.headers,
  });
}

async function isFirstRun(): Promise<boolean> {
  try {
    const databases = await indexedDB.databases();
    return !databases.some((db) => db.name === 'youtubei.js');
  } catch {
    return true;
  }
}

async function create(fetch: typeof globalThis.fetch = simpleRequestFetch): Promise<Innertube> {
  const started = performance.now();
  const { Innertube, Platform, UniversalCache } = await import('youtubei.js/web');

  // Runs the player's signature and n-parameter functions, which YouTube.js
  // extracts from YouTube's player script (as Kira does).
  Platform.shim.eval = async (data: Types.BuildScriptResult, env: Record<string, Types.VMPrimative>) => {
    const properties: string[] = [];
    if (env.n) properties.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`);
    if (env.sig) properties.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`);
    return new Function(`${data.output}\nreturn { ${properties.join(', ')} }`)();
  };

  const firstRun = await isFirstRun();
  try {
    const yt = await Innertube.create({
      cache: new UniversalCache(true),
      fetch,
      retrieve_player: true,
    });
    const client = yt.session.context.client;
    trackLog.i(
      `InnerTube ready in ${Math.round(performance.now() - started)}ms ` +
        `(${client.clientName} ${client.clientVersion}, player ${yt.session.player?.player_id ?? 'none'})`,
    );
    return yt;
  } catch (error) {
    // YouTube.js falls back to a locally generated session when /sw.js_data
    // fails on the very first run, and those sessions fail playback later.
    // Dropping its cache makes the next start retry for real (Kira does this).
    if (firstRun) indexedDB.deleteDatabase('youtubei.js');
    trackLog.e(`InnerTube failed to start: ${String(error)}`);
    throw error;
  }
}
