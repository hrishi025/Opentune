import { ChevronRight } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { SiDiscord, SiSpotify, SiYoutubemusic } from 'react-icons/si';
import type { Capability } from '@opentune/shared/bridge';
import { PageHeader } from '@/components/PageHeader';
import { useExtension, type ExtensionStatus } from '@/extension/useExtension';
import { currentBrowser, downloadsFor, type Browser } from '@/extension/downloads';
import { useExtensionUpdate, usePublishedExtension } from '@/extension/useExtensionUpdate';
import { useYtAuth, type YtAuthStatus } from '@/extension/useYtAuth';
import { PrefetchLink } from '@/components/PrefetchLink';
import { getSafariRelayConfig, importSafariRelayLink } from '@/extension/safariRelayConfig';
import { DiscordIntegration, SpotifyIntegration } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

interface Integration {
  name: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  color: string;
  capability: Capability;
  /** What the row says when the extension serves this integration. */
  ready: string;
}

const INTEGRATIONS: Integration[] = [
  { name: 'YouTube Music', Icon: SiYoutubemusic, color: '#ff0033', capability: 'yt', ready: 'Playback ready · not signed in' },
  { name: 'Spotify', Icon: SiSpotify, color: '#1ed760', capability: 'spotify', ready: 'Not connected' },
  { name: 'Discord', Icon: SiDiscord, color: '#5865f2', capability: 'discord', ready: 'Off' },
];

/** YouTube Music's row: who requests act as, once the extension reports it. */
function youtubeStatus(auth: YtAuthStatus): string | null {
  if (auth.state !== 'ready') return null;
  const { browserSignedIn, connected, active } = auth.auth;
  if (!browserSignedIn) return 'Playback ready · not signed in';
  if (!connected) return 'Disconnected';
  return active ? `Signed in as ${active.name}` : 'Signed in · no account could be read';
}

/** One integration's state, honest about what this extension version can do. */
function integrationStatus(status: ExtensionStatus, integration: Integration, auth: YtAuthStatus, usingPhoneRelay: boolean): string {
  if (status.state === 'checking') return 'Checking…';
  if (status.state === 'missing') return 'Needs the extension';
  if (!status.extension.info.capabilities.includes(integration.capability)) return 'Not available in this version yet';
  if (status.extension.bridge.transport === 'backend' && integration.capability === 'yt') {
    return usingPhoneRelay ? 'Android relay saved' : 'Phone relay not configured';
  }
  return (integration.capability === 'yt' && youtubeStatus(auth)) || integration.ready;
}

export default function ExtensionPage() {
  const status = useExtension();
  const update = useExtensionUpdate();
  const DOWNLOADS = downloadsFor(usePublishedExtension());
  const auth = useYtAuth();
  const [chosen, setChosen] = useState<Browser | null>(null);
  const [updating, setUpdating] = useState(false);
  const [relayLink, setRelayLink] = useState('');
  const [relayImportError, setRelayImportError] = useState<string | null>(null);
  const downloads = [...DOWNLOADS].sort((a, b) => Number(b.browser === currentBrowser) - Number(a.browser === currentBrowser));
  const safariBackend = status.state === 'present' && status.extension.bridge.transport === 'backend';
  const safariRelay = getSafariRelayConfig();
  const installedBrowser: Browser | null =
    status.state === 'present' && !safariBackend
      ? (status.extension.info.browser === 'firefox' ? 'firefox' : 'chrome')
      : null;
  const forUpdate = DOWNLOADS.find((d) => d.browser === (installedBrowser ?? currentBrowser))!;
  const steps = DOWNLOADS.find((d) => d.browser === chosen)?.steps;

  const importRelay = () => {
    if (!importSafariRelayLink(relayLink)) {
      setRelayImportError('That link is invalid or could not be saved. Copy a fresh link from NepTune Relay and try again.');
      return;
    }
    window.location.reload();
  };

  return (
    <div className={settingsUi.centered}>
      <PageHeader title={safariBackend ? 'Safari Playback' : 'NepTune Extension'} back={{ to: '/settings', label: 'Settings' }} />
      <div className={settingsUi.body}>
        <section className={settingsUi.group} aria-live="polite">
          <div className={settingsUi.row}>
            <span>Status</span>
            <span className={settingsUi.value}>
              {status.state === 'checking' && 'Checking…'}
              {status.state === 'missing' && 'Not installed'}
              {status.state === 'present' && (
                <>
                  <span className={settingsUi.dot} aria-hidden="true" />
                  {safariBackend ? 'Safari web player' : `Installed · v${status.extension.info.version}`}
                </>
              )}
            </span>
          </div>
          {update.state !== 'unknown' && (
            <div className={settingsUi.row}>
              <span>Latest</span>
              <span className={settingsUi.value}>
                v{update.latest.version}
                {update.state === 'current' && ' · Up to date'}
              </span>
            </div>
          )}
          {status.state === 'present' && (
            <div className={settingsUi.row}>
              <span>Connection</span>
              <span className={settingsUi.value}>
                {safariBackend
                  ? safariRelay.usingPhone
                    ? `Android relay saved · ${new URL(safariRelay.apiUrl).hostname}`
                    : 'Cloud proxy · may be blocked by YouTube'
                  : `${status.extension.bridge.transport === 'external' ? 'Direct' : 'Page relay'} · ${
                      status.extension.info.browser === 'firefox' ? 'Firefox' : 'Chromium'
                    }`}
              </span>
            </div>
          )}
        </section>
        {update.state === 'available' && (
          <>
            <a
              className={`${settingsUi.group} ${settingsUi.download} mt-3`}
              href={forUpdate.href}
              download
              onClick={() => setUpdating(true)}
            >
              <span className={settingsUi.updateDot} aria-hidden="true" />
              <span className={settingsUi.downloadText}>
                <span className={settingsUi.downloadTitle}>Update to v{update.latest.version}</span>
                <span className={settingsUi.downloadDetail}>
                  You have v{update.installed}. Download the new {forUpdate.browser === 'firefox' ? 'Firefox' : 'Chrome'}{' '}
                  build, then reload the extension.
                </span>
              </span>
              <ChevronRight size={16} strokeWidth={2.4} className={settingsUi.chevron} />
            </a>
            {updating && (
              <ol className={settingsUi.steps}>
                {forUpdate.updateSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
          </>
        )}
        <p className={settingsUi.footer}>
          {safariBackend
            ? 'On iPhone Safari, the Android relay sends YouTube playback requests through your own network. No YouTube login is needed. Addons and most lyric providers work without it.'
            : 'The extension does the networking and sign-in work a web page isn’t allowed to do. Addons and most lyric providers work without it.'}
        </p>

        {safariBackend && (
          <>
            <h2 className={settingsUi.sectionHeader}>Android relay</h2>
            <section className={settingsUi.group}>
              <div className={settingsUi.row}>
                <span className={settingsUi.rowText}>
                  <span>{safariRelay.usingPhone ? 'Phone relay saved' : 'Phone relay not configured'}</span>
                  <span className={settingsUi.rowDetail}>
                    {safariRelay.usingPhone
                      ? 'This app remembers the relay URL and key locally.'
                      : 'Start NepTune Relay on Android, then scan its QR code with this iPhone.'}
                  </span>
                </span>
                <span className={settingsUi.value}>{safariRelay.usingPhone ? 'Saved' : 'Needed for playback'}</span>
              </div>
            </section>
            <section className={`${settingsUi.group} mt-3 p-4`}>
              <label htmlFor="android-relay-share-link" className="type-body-emphasized text-primary">
                Import relay into this app
              </label>
              <p className="mt-1 type-callout text-secondary">
                iOS keeps Safari and Home Screen app data separate. Copy the link from NepTune Relay on Android and paste it here.
              </p>
              <textarea
                id="android-relay-share-link"
                className="mt-3 min-h-24 w-full resize-y rounded-[10px] border-0 bg-quaternary px-3 py-2 type-body-reduced text-primary outline-offset-2 placeholder:text-tertiary"
                aria-label="Android relay share link"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                rows={3}
                value={relayLink}
                placeholder="Paste the link from NepTune Relay"
                onChange={(event) => {
                  setRelayLink(event.currentTarget.value);
                  setRelayImportError(null);
                }}
              />
              {relayImportError && (
                <p className="mt-2 type-callout text-[var(--systemRed)]" role="alert">
                  {relayImportError}
                </p>
              )}
              <button
                className="mt-3 min-h-11 rounded-[12px] bg-key-bg px-4 type-body-emphasized text-primary disabled:opacity-50"
                onClick={importRelay}
                disabled={!relayLink.trim()}
              >
                Save relay in this app
              </button>
            </section>
            <p className={settingsUi.footer}>
              The player link contains a private relay key. Keep it to yourself; anyone with the link can use your phone’s
              relay while it is running.
            </p>
            <p className={settingsUi.footer}>
              The earlier YouTube sign-in could not unlock playback and is no longer used; NepTune removes its saved
              browser token. If you approved it, review or revoke that access in{' '}
              <a className={settingsUi.inlineLink} href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">
                your Google Account connections
              </a>
              .
            </p>
          </>
        )}

        {!safariBackend && (
          <>
            <h2 className={settingsUi.sectionHeader}>Get the extension</h2>
            <section className={settingsUi.group}>
              {downloads.map(({ browser, title, detail, href, Icon }) => (
                <a
                  key={browser}
                  className={settingsUi.download}
                  href={href}
                  download
                  onClick={() => setChosen(browser)}
                >
                  <Icon size={28} className="text-primary" />
                  <span className={settingsUi.downloadText}>
                    <span className={settingsUi.downloadTitle}>{title}</span>
                    <span className={settingsUi.downloadDetail}>
                      {detail}
                      {browser === currentBrowser && ' · This browser'}
                    </span>
                  </span>
                  <ChevronRight size={16} strokeWidth={2.4} className={settingsUi.chevron} />
                </a>
              ))}
            </section>
            {steps ? (
              <ol className={settingsUi.steps}>
                {steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : (
              <p className={settingsUi.footer}>Pick your browser to download the extension and see how to install it.</p>
            )}
          </>
        )}

        <h2 className={settingsUi.sectionHeader}>Integrations</h2>
        <section className={settingsUi.group}>
          {INTEGRATIONS.map((integration) => (
            <div key={integration.name} className={settingsUi.integration}>
              <span className={settingsUi.integrationIcon} style={{ backgroundColor: integration.color }}>
                <integration.Icon size={15} />
              </span>
              <span className={settingsUi.integrationName}>{integration.name}</span>
              {status.state === 'present' && integration.capability === 'spotify' ? (
                <SpotifyIntegration />
              ) : status.state === 'present' && integration.capability === 'discord' ? (
                <DiscordIntegration />
              ) : (
                <span className={settingsUi.value}>{integrationStatus(status, integration, auth, safariRelay.usingPhone)}</span>
              )}
            </div>
          ))}
        </section>
        {auth.state === 'ready' && auth.auth.problem && (
          <p className={settingsUi.footer}>YouTube Music: {auth.auth.problem}.</p>
        )}
        {!safariBackend && (
          <p className={settingsUi.footer}>
            Sign-ins stay inside the extension: this page only ever sees results, never your cookies or tokens.
          </p>
        )}
        <p className={settingsUi.footer}>
          Spotify Canvas, Discord presence and Listen Together are in{' '}
          <PrefetchLink to="/settings" className={settingsUi.inlineLink}>
            Settings
          </PrefetchLink>
          .
        </p>
      </div>
    </div>
  );
}
