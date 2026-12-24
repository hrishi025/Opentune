/** Build-time configuration, from Vite's `VITE_*` environment variables. */
export const config = {
  /** Pinned in development by the manifest `key` (web/extension/wxt.config.ts). */
  chromiumExtensionId: import.meta.env.VITE_EXTENSION_ID_CHROMIUM || DEV_EXTENSION_ID,
  /** The extension packages (web/extension: `pnpm package` copies them into public/downloads). */
  extensionChromeUrl: import.meta.env.VITE_EXTENSION_CHROME_URL || `${import.meta.env.BASE_URL}downloads/opentune-extension-chrome.zip`,
  extensionFirefoxUrl: import.meta.env.VITE_EXTENSION_FIREFOX_URL || `${import.meta.env.BASE_URL}downloads/opentune-extension-firefox.zip`,
  /** The version the zips above hold, for the "update available" notice. */
  extensionManifestUrl: import.meta.env.VITE_EXTENSION_MANIFEST_URL || `${import.meta.env.BASE_URL}downloads/extension.json`,
  /** Anonymous YouTube proxy used only when the app is opened in iOS Safari. */
  safariApiUrl: import.meta.env.VITE_SAFARI_API_URL || 'https://api-server-five-gamma.vercel.app',
  androidAppUrl: import.meta.env.VITE_ANDROID_APP_URL || 'https://github.com/justshivv/Opentune/releases/latest',
} as const;
