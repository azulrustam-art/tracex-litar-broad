/**
 * Community Google Sign-In & Coupon Activation modal for TraceX Litar Broad
 * (PROFIXER MAJU ENTERPRISE).
 *
 * Connects to `tracex-auth-worker` (`POST /auth/google`, `POST /coupons/redeem`,
 * `POST /entitlement/verify`). Completely isolated from the board viewer and
 * `isolateBoardview: true`, and never clears `tracex_db` or library files on logout.
 */
import { useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconBrandGoogle,
  IconCheck,
  IconKey,
  IconLogout,
  IconRefresh,
  IconSettings,
  IconShieldCheck,
  IconUserCircle,
  IconX,
} from '@tabler/icons-react';
import { useT } from '../i18n/react';
import {
  communityAuthStore,
  useCommunityAuth,
  type CommunityErrorInfo,
  type EntitlementStatus,
} from '../store/community-auth-store';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            el: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              width?: number;
            },
          ) => void;
          prompt: () => void;
        };
      };
    };
  }
}

let gisScriptPromise: Promise<boolean> | null = null;

function loadGoogleIdentityScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-tracex-gis="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.google?.accounts?.id)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.tracexGis = '1';
    script.onload = () => resolve(Boolean(window.google?.accounts?.id));
    script.onerror = () => {
      gisScriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function shortFingerprint(fp: string): string {
  if (!fp) return '…';
  if (fp.length <= 16) return fp;
  return `${fp.slice(0, 8)}…${fp.slice(-8)}`;
}

/**
 * Toolbar button opening the Community Account modal, showing status dot and
 * active tier (or "Account" when inactive).
 */
export function CommunityAccountBadge() {
  const t = useT();
  const auth = useCommunityAuth();
  const status: EntitlementStatus = auth.entitlementStatus;
  const label =
    status === 'active' || status === 'offline_grace'
      ? (auth.activeCoupon?.tier || t('community.badge.active', 'Active'))
      : t('community.badge.label', 'Account');

  return (
    <button
      type="button"
      className={`toolbar-btn toolbar-quiet toolbar-community-btn status-${status}`}
      data-testid="toolbar-community-btn"
      onClick={() => communityAuthStore.openModal()}
      data-tooltip={t('community.badge.tooltip', 'Community account & coupon activation')}
      aria-label={t('community.badge.tooltip', 'Community account & coupon activation')}
    >
      {status === 'active' || status === 'offline_grace' ? (
        <IconShieldCheck size={15} stroke={1.9} />
      ) : (
        <IconUserCircle size={15} stroke={1.85} />
      )}
      <span className={`toolbar-community-dot status-${status}`} aria-hidden="true" />
      <span className="toolbar-community-label">{label}</span>
    </button>
  );
}

export function CommunityAccountModal() {
  const t = useT();
  const auth = useCommunityAuth();
  const gisContainerRef = useRef<HTMLDivElement>(null);

  const [couponInput, setCouponInput] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIdToken, setManualIdToken] = useState('');
  const [workerDraft, setWorkerDraft] = useState(auth.workerUrl);
  const [clientIdDraft, setClientIdDraft] = useState(auth.googleClientId);
  const [configSavedNotice, setConfigSavedNotice] = useState(false);
  const [gisUnavailable, setGisUnavailable] = useState(false);
  const [gisReady, setGisReady] = useState(false);
  const [successNotice, setSuccessNotice] = useState('');

  useEffect(() => {
    if (!auth.modalOpen) return;
    setWorkerDraft(auth.workerUrl);
    setClientIdDraft(auth.googleClientId);
    setConfigSavedNotice(false);
    setSuccessNotice('');
  }, [auth.modalOpen, auth.workerUrl, auth.googleClientId]);

  useEffect(() => {
    if (!auth.modalOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') communityAuthStore.closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [auth.modalOpen]);

  useEffect(() => {
    if (!auth.modalOpen || auth.user || !auth.googleClientId) {
      setGisReady(false);
      return undefined;
    }
    let alive = true;
    setGisUnavailable(false);
    setGisReady(false);
    void loadGoogleIdentityScript().then((loaded) => {
      if (!alive) return;
      if (!loaded || !window.google?.accounts?.id) {
        setGisUnavailable(true);
        setGisReady(false);
        return;
      }
      window.google.accounts.id.initialize({
        client_id: auth.googleClientId,
        callback: (resp) => {
          if (resp?.credential) {
            void communityAuthStore.signInWithGoogleIdToken(resp.credential);
          }
        },
      });
      if (gisContainerRef.current) {
        gisContainerRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(gisContainerRef.current, {
          theme: 'filled_black',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          width: 280,
        });
        setGisReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [auth.modalOpen, auth.user, auth.googleClientId]);

  if (!auth.modalOpen) return null;

  const formatErrorMessage = (err: CommunityErrorInfo): string => {
    switch (err.code) {
      case 'WORKER_URL_MISSING':
        return t('community.error.workerMissing', 'Worker URL is not configured. Open Worker & Google setup below.');
      case 'GOOGLE_ID_TOKEN_REQUIRED':
        return t('community.error.googleTokenRequired', 'Please provide a valid Google ID token.');
      case 'INVALID_GOOGLE_ID_TOKEN':
      case 'GOOGLE_TOKEN_CLAIMS_INVALID':
        return t('community.error.googleTokenInvalid', 'Google sign-in token could not be verified.');
      case 'SESSION_TOKEN_REQUIRED':
      case 'INVALID_SESSION_TOKEN':
      case 'USER_NOT_FOUND':
        return t('community.error.sessionExpired', 'Session expired. Please sign in with Google again.');
      case 'COUPON_CODE_REQUIRED':
        return t('community.error.couponRequired', 'Please enter a coupon code (e.g. TX-PRO-XXXX-XXXX).');
      case 'COUPON_NOT_FOUND':
        return t('community.error.couponNotFound', 'Coupon code was not found. Please check and try again.');
      case 'COUPON_REVOKED':
      case 'DEVICE_REVOKED':
        return t('community.error.couponRevoked', 'HTTP 403: This coupon or device activation has been revoked.');
      case 'COUPON_EXPIRED':
      case 'ENTITLEMENT_EXPIRED':
        return t('community.error.couponExpired', 'HTTP 403: This coupon or entitlement has expired.');
      case 'MAX_DEVICES_REACHED':
        return t('community.error.maxDevices', 'HTTP 403: Maximum device limit reached for this coupon.');
      case 'DEVICE_MISMATCH':
        return t('community.error.deviceMismatch', 'HTTP 403: This token belongs to a different device fingerprint.');
      case 'COUPON_ALREADY_REDEEMED':
        return t('community.error.alreadyRedeemed', 'HTTP 409: This coupon is already bound to another account.');
      case 'NETWORK_ERROR':
        return t('community.error.network', 'Could not reach the licensing server. Offline grace applies if valid.');
      default:
        return t('community.error.generic', 'Request failed ({code}).', { code: err.code });
    }
  };

  const statusLabel = (s: EntitlementStatus): string => {
    switch (s) {
      case 'active': return t('community.status.active', 'Active');
      case 'offline_grace': return t('community.status.offlineGrace', 'Offline grace');
      case 'revoked': return t('community.status.revoked', 'Revoked');
      case 'expired': return t('community.status.expired', 'Expired');
      default: return t('community.status.none', 'Not active');
    }
  };

  const handleGooglePrompt = () => {
    if (!auth.googleClientId) {
      setManualOpen(true);
      return;
    }
    if (window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
    } else {
      setGisUnavailable(true);
      setManualOpen(true);
    }
  };

  const handleManualSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessNotice('');
    const ok = await communityAuthStore.signInWithGoogleIdToken(manualIdToken);
    if (ok) {
      setManualIdToken('');
      setManualOpen(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessNotice('');
    const ok = await communityAuthStore.redeemCoupon(couponInput);
    if (ok) {
      setCouponInput('');
      setSuccessNotice(t('community.notice.redeemed', 'Coupon activated for this device.'));
    }
  };

  const handleVerifyNow = async () => {
    setSuccessNotice('');
    const res = await communityAuthStore.verifyEntitlement();
    if (res === 'active') {
      setSuccessNotice(t('community.notice.verified', 'Entitlement verified online.'));
    } else if (res === 'offline_grace') {
      setSuccessNotice(t('community.notice.offlineGrace', 'Server unreachable — offline grace period active.'));
    }
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    communityAuthStore.setConfig({
      workerUrl: workerDraft,
      googleClientId: clientIdDraft,
    });
    setConfigSavedNotice(true);
  };

  const handleLogout = () => {
    setSuccessNotice('');
    setCouponInput('');
    communityAuthStore.logoutClearSession();
  };

  return (
    <div
      className="community-modal-backdrop"
      data-testid="community-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) communityAuthStore.closeModal();
      }}
    >
      <div
        className="community-modal"
        data-testid="community-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('community.modal.title', 'TraceX Community Account')}
      >
        <div className="community-modal-header">
          <div className="community-modal-title-wrap">
            <span className="community-modal-title">
              {t('community.modal.title', 'TraceX Community Account')}
            </span>
            <span className="community-enterprise-tag" translate="no">
              PROFIXER MAJU ENTERPRISE
            </span>
          </div>
          <div className="community-modal-head-right">
            <span
              className={`community-status-pill status-${auth.entitlementStatus}`}
              data-testid="community-status-pill"
            >
              {statusLabel(auth.entitlementStatus)}
            </span>
            <button
              type="button"
              className="community-icon-btn"
              data-testid="community-modal-close"
              onClick={() => communityAuthStore.closeModal()}
              aria-label={t('community.modal.close', 'Close')}
            >
              <IconX size={16} />
            </button>
          </div>
        </div>

        <div className="community-modal-body">
          {auth.error && (
            <div className="community-alert is-error" data-testid="community-error-banner" role="alert">
              <IconAlertTriangle size={15} />
              <span>{formatErrorMessage(auth.error)}</span>
            </div>
          )}

          {successNotice && !auth.error && (
            <div className="community-alert is-success" data-testid="community-success-banner">
              <IconCheck size={15} />
              <span>{successNotice}</span>
            </div>
          )}

          {!auth.user ? (
            <section className="community-card">
              <h4 className="community-card-title">
                {t('community.signin.heading', 'Sign in with Google')}
              </h4>
              <p className="community-muted">
                {t('community.signin.desc', 'Sign in with your Google account to bind activation coupons and sync your community entitlement.')}
              </p>

              <div className="community-google-wrap">
                {auth.googleClientId && <div ref={gisContainerRef} className="community-gis-slot" />}
                {!gisReady && (
                  <button
                    type="button"
                    className="community-btn community-btn-primary"
                    data-testid="community-google-signin-btn"
                    disabled={auth.busy}
                    onClick={handleGooglePrompt}
                  >
                    <IconBrandGoogle size={15} />
                    <span>{t('community.signin.button', 'Sign in with Google')}</span>
                  </button>
                )}
              </div>

              {gisUnavailable && (
                <p className="community-hint">
                  {t('community.signin.gisUnavailable', 'Google Identity script could not load (offline or blocked). You can paste an ID token below for staging tests.')}
                </p>
              )}

              <button
                type="button"
                className="community-link-btn"
                data-testid="community-manual-token-toggle"
                onClick={() => setManualOpen(v => !v)}
              >
                {manualOpen
                  ? t('community.signin.hideManual', 'Hide manual Google ID token')
                  : t('community.signin.showManual', 'Use Google ID token (staging / test)')}
              </button>

              {manualOpen && (
                <form className="community-form" onSubmit={e => void handleManualSignIn(e)}>
                  <input
                    type="text"
                    className="community-input"
                    data-testid="community-id-token-input"
                    placeholder={t('community.signin.tokenPlaceholder', 'Paste Google ID token...')}
                    value={manualIdToken}
                    onChange={e => setManualIdToken(e.target.value)}
                    onKeyDown={e => e.stopPropagation()}
                  />
                  <button
                    type="submit"
                    className="community-btn"
                    data-testid="community-id-token-submit"
                    disabled={auth.busy || !manualIdToken.trim()}
                  >
                    {t('community.signin.tokenSubmit', 'Verify & Sign In')}
                  </button>
                </form>
              )}
            </section>
          ) : (
            <section className="community-card" data-testid="community-account-card">
              <div className="community-account-row">
                <div>
                  <div className="community-account-name">{auth.user.name || auth.user.email}</div>
                  <div className="community-account-email" data-testid="community-user-email" translate="no">
                    {auth.user.email}
                  </div>
                </div>
                <span className="community-meta-tag" translate="no">
                  {auth.gracePeriodDays}d grace
                </span>
              </div>

              {auth.activeCoupon ? (
                <div className="community-coupon-summary" data-testid="community-active-coupon">
                  <div className="community-kv">
                    <span>{t('community.coupon.activeLabel', 'Active coupon')}</span>
                    <strong translate="no">{auth.activeCoupon.code}</strong>
                  </div>
                  <div className="community-kv">
                    <span>{t('community.coupon.tierLabel', 'Tier')}</span>
                    <strong translate="no">{auth.activeCoupon.tier}</strong>
                  </div>
                  <div className="community-kv">
                    <span>{t('community.coupon.devicesLabel', 'Devices')}</span>
                    <strong translate="no">
                      {auth.activeCoupon.activeDevices ?? 1} / {auth.activeCoupon.maxDevices}
                    </strong>
                  </div>
                  <div className="community-kv">
                    <span>{t('community.coupon.expiresLabel', 'Valid until')}</span>
                    <strong>{formatDate(auth.entitlement?.expiresAt ?? auth.activeCoupon.expiresAt)}</strong>
                  </div>
                </div>
              ) : (
                <p className="community-muted">
                  {t('community.coupon.none', 'No active coupon is bound to this account yet.')}
                </p>
              )}

              <div className="community-meta-row">
                <span>
                  {t('community.device.label', 'Device ID')}:{' '}
                  <code data-testid="community-device-fp" translate="no">
                    {shortFingerprint(auth.deviceFingerprint)}
                  </code>
                </span>
                <span>
                  {t('community.device.lastVerified', 'Last verified')}:{' '}
                  <strong>{formatDate(auth.lastVerifiedAt)}</strong>
                </span>
              </div>
            </section>
          )}

          <section className="community-card">
            <h4 className="community-card-title">
              <IconKey size={14} />
              <span>{t('community.redeem.heading', 'Activate Coupon')}</span>
            </h4>
            <form className="community-redeem-form" onSubmit={e => void handleRedeem(e)}>
              <input
                type="text"
                className="community-input community-input-mono"
                data-testid="community-coupon-input"
                placeholder="TX-PRO-XXXX-XXXX"
                value={couponInput}
                onChange={e => setCouponInput(e.target.value.toUpperCase())}
                onKeyDown={e => e.stopPropagation()}
                disabled={!auth.user || auth.busy}
              />
              <button
                type="submit"
                className="community-btn community-btn-primary"
                data-testid="community-coupon-submit"
                disabled={!auth.user || auth.busy || !couponInput.trim()}
              >
                {t('community.redeem.button', 'Activate')}
              </button>
            </form>
            {!auth.user && (
              <p className="community-hint">
                {t('community.redeem.signinFirst', 'Sign in with Google first before activating a coupon code.')}
              </p>
            )}
          </section>

          <details className="community-config-details" data-testid="community-config-details">
            <summary>
              <IconSettings size={13} />
              <span>{t('community.config.heading', 'Worker & Google OAuth settings')}</span>
            </summary>
            <form className="community-form" onSubmit={handleSaveConfig}>
              <label className="community-field">
                <span>{t('community.config.workerUrl', 'Auth Worker URL')}</span>
                <input
                  type="url"
                  className="community-input community-input-mono"
                  data-testid="community-worker-url-input"
                  placeholder="https://tracex-auth-worker.azulrustam.workers.dev"
                  value={workerDraft}
                  onChange={e => {
                    setWorkerDraft(e.target.value);
                    setConfigSavedNotice(false);
                  }}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
              <label className="community-field">
                <span>{t('community.config.clientId', 'Google OAuth Client ID')}</span>
                <input
                  type="text"
                  className="community-input community-input-mono"
                  data-testid="community-google-client-id-input"
                  placeholder="575689730785-uvktknngjar62eglk9t7kkj48ijgg6k9.apps.googleusercontent.com"
                  value={clientIdDraft}
                  onChange={e => {
                    setClientIdDraft(e.target.value);
                    setConfigSavedNotice(false);
                  }}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
              <div className="community-config-actions">
                <button type="submit" className="community-btn" data-testid="community-config-save">
                  {t('community.config.save', 'Save settings')}
                </button>
                {configSavedNotice && (
                  <span className="community-saved-tag">{t('community.config.saved', 'Saved')}</span>
                )}
              </div>
            </form>
          </details>
        </div>

        <div className="community-modal-footer">
          <p className="community-footer-note">
            {t('community.footer.isolated', 'Signing out clears only this session. Library files and LOCAL notes in tracex_db are preserved.')}
          </p>
          <div className="community-footer-actions">
            {auth.entitlementToken && (
              <button
                type="button"
                className="community-btn"
                data-testid="community-verify-btn"
                disabled={auth.verifying}
                onClick={() => void handleVerifyNow()}
              >
                <IconRefresh size={14} />
                <span>{t('community.actions.verify', 'Verify now')}</span>
              </button>
            )}
            {(auth.user || auth.sessionToken || auth.entitlementToken) && (
              <button
                type="button"
                className="community-btn community-btn-danger"
                data-testid="community-logout-btn"
                onClick={handleLogout}
              >
                <IconLogout size={14} />
                <span>{t('community.actions.logout', 'Sign out / Clear local session')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
