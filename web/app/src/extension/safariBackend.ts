import {
  BRIDGE_PROTOCOL,
  BridgeCallError,
  type Bridge,
  type BridgeMethod,
  type CallOptions,
  type HttpResponse,
  type ParamsOf,
  type ResultOf,
  type YtAuthState,
  type YtFetchParams,
} from '@opentune/shared/bridge';

const IDENTITY_HEADERS = new Set(['authorization', 'cookie', 'origin', 'referer', 'x-origin', 'x-goog-authuser', 'x-goog-pageid']);
const TEXT_TYPES = /^(text\/|application\/(json|javascript|x-javascript|xml))/i;
const MAX_BRIDGE_RESPONSE_BYTES = 16 * 1024 * 1024;

const SIGNED_OUT: YtAuthState = {
  browserSignedIn: false,
  connected: true,
  signedIn: false,
  accounts: [],
  active: null,
  problem: null,
};

export function isIOSSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && /Safari/i.test(ua) && !/(CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android)/i.test(ua);
}

function decodeBody(params: YtFetchParams): BodyInit | undefined {
  if (params.body === undefined) return undefined;
  if (params.bodyEncoding !== 'base64') return params.body;
  const binary = atob(params.body);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function toBridgeResponse(response: Response, requestedUrl: string): Promise<HttpResponse> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_BRIDGE_RESPONSE_BYTES) {
    throw new BridgeCallError('unavailable', 'YouTube response exceeded the Safari proxy limit');
  }

  const contentType = response.headers.get('content-type') ?? '';
  const bodyEncoding = TEXT_TYPES.test(contentType) || !contentType ? 'text' : 'base64';
  const headers: Record<string, string> = {};
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified']) {
    const value = response.headers.get(name);
    if (value) headers[name] = value;
  }

  return {
    status: response.status,
    headers,
    body: bodyEncoding === 'text' ? new TextDecoder().decode(bytes) : encodeBase64(bytes),
    bodyEncoding,
    url: requestedUrl,
  };
}

export class SafariBackendBridge implements Bridge {
  readonly transport = 'backend' as const;

  constructor(
    private readonly apiUrl: string,
    private readonly accessKey: string | null = null,
  ) {}

  async call<M extends BridgeMethod>(method: M, params: ParamsOf<M>, options?: CallOptions): Promise<ResultOf<M>> {
    switch (method) {
      case 'ping':
        return {
          version: 'safari-proxy/1',
          protocol: BRIDGE_PROTOCOL,
          browser: 'safari',
          capabilities: ['yt'],
        } as ResultOf<M>;
      case 'yt.authState':
        return SIGNED_OUT as ResultOf<M>;
      case 'yt.fetch':
        return (await this.fetchYouTube(params as YtFetchParams, options)) as ResultOf<M>;
      default:
        throw new BridgeCallError('unsupported', `Safari guest mode does not support ${method}`);
    }
  }

  subscribe(): () => void {
    return () => {};
  }

  private async fetchYouTube(params: YtFetchParams, options?: CallOptions): Promise<HttpResponse> {
    if (params.auth) {
      throw new BridgeCallError('unsupported', 'Safari guest mode does not support signed-in YouTube requests');
    }

    const target = new URL(params.url);
    const proxy = new URL('/api/proxy/youtube', this.apiUrl);
    proxy.searchParams.set('url', target.toString());

    const headers = new Headers();
    for (const [name, value] of Object.entries(params.headers ?? {})) {
      if (!IDENTITY_HEADERS.has(name.toLowerCase())) headers.set(name, value);
    }
    if (this.accessKey) headers.set('X-NepTune-Relay-Key', this.accessKey);

    const controller = new AbortController();
    const timeoutMs = options?.timeoutMs ?? 25_000;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const abort = () => controller.abort(options?.signal?.reason);

    if (options?.signal?.aborted) abort();
    else options?.signal?.addEventListener('abort', abort, { once: true });

    try {
      const response = await fetch(proxy, {
        method: params.method ?? 'GET',
        headers,
        body: params.method === 'GET' || params.method === 'HEAD' ? undefined : decodeBody(params),
        credentials: 'omit',
        signal: controller.signal,
      });
      return await toBridgeResponse(response, target.toString());
    } catch (error) {
      if (options?.signal?.aborted) throw options.signal.reason ?? error;
      throw new BridgeCallError(timedOut ? 'timeout' : 'unavailable', `Safari YouTube proxy request failed: ${String(error)}`);
    } finally {
      clearTimeout(timeout);
      options?.signal?.removeEventListener('abort', abort);
    }
  }
}
