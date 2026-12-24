import { create } from 'zustand';

/**
 * Safari guest mode's YouTube sign-in: Google's TV device flow (google.com/device and a code),
 * so no cookie or password is ever typed into this page. The OAuth tokens stay in this
 * browser's storage and ride only on InnerTube requests through the Safari proxy.
 */
const STORAGE_KEY = 'opentune:safari:youtube-oauth';

export type SafariYtCredentials = Record<string, unknown>;

export type SafariYtAuth =
  | { state: 'signed-out'; error?: string }
  | { state: 'starting' }
  | { state: 'pending'; userCode: string; verificationUrl: string }
  | { state: 'signed-in' };

export function loadSafariCredentials(): SafariYtCredentials | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SafariYtCredentials) : null;
  } catch {
    return null;
  }
}

export function saveSafariCredentials(credentials: SafariYtCredentials) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(credentials));
}

export function hasSafariYtSignIn(): boolean {
  return loadSafariCredentials() !== null;
}

export const useSafariYtAuth = create<{ auth: SafariYtAuth }>(() => ({
  auth: hasSafariYtSignIn() ? { state: 'signed-in' } : { state: 'signed-out' },
}));

const setAuth = (auth: SafariYtAuth) => useSafariYtAuth.setState({ auth });

export async function signInSafariYouTube(): Promise<void> {
  setAuth({ state: 'starting' });
  try {
    const { startSafariSignIn } = await import('@/playback/youtube/innertube');
    await startSafariSignIn((userCode, verificationUrl) => setAuth({ state: 'pending', userCode, verificationUrl }));
    setAuth({ state: 'signed-in' });
  } catch (error) {
    setAuth({ state: 'signed-out', error: error instanceof Error ? error.message : String(error) });
  }
}

export async function signOutSafariYouTube(): Promise<void> {
  localStorage.removeItem(STORAGE_KEY);
  setAuth({ state: 'signed-out' });
  const { resetSafariSignIn } = await import('@/playback/youtube/innertube');
  await resetSafariSignIn();
}
