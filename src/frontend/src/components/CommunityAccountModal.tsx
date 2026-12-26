/**
 * TraceX Login — Technician License & Device Activation modal
 * (PROFIXER MAJU ENTERPRISE).
 *
 * Implements 3 explicit UI states:
 *   1. `logged_out`     — Google Sign-In (inline GIS on WebApp, loopback system
 *                         browser on Electron desktop; never `file://`)
 *   2. `signed_in_free` — Email profile, Sign out, TX-PRO-... coupon activation
 *   3. `pro_active`     — PRO badge, remaining days, and 2 device slot panels
 *                         (PC / Desktop + Tablet / Phone) with Release Slot
 *
 * Connects to `tracex-auth-worker` (`POST /auth/google`, `POST /coupons/redeem`,
 * `POST /entitlement/verify`, `GET /devices/status`, `POST /devices/release`).
 * Completely isolated from the board viewer (`isolateBoardview: true`) and never
 * clears `tracex_db` or library files on logout.
 */
import { useEffect, useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconBrandGoogle,
  IconCheck,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconKey,
  IconLogout,
  IconRefresh,
  IconSettings,
  IconShieldCheck,
  IconTrash,
  IconUserCircle,
  IconX,
} from '@tabler/icons-react';
import { useT } from '../i18n/react';
import { platformAdapter, type DeviceSlotType } from '../lib/platform-adapter';
import {
  communityAuthStore,
  computeDaysRemaining,
  useCommunityAuth,
  type CommunityErrorInfo,
  type DeviceSlotSummary,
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

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function shortFingerprint(fp: string): string {
  if (!fp) return '…';
  if (fp.length <= 16) return fp;
  return `${fp.slice(0, 8)}…${fp.slice(-8)}`;
}

/**
 * Toolbar button opening the TraceX Login modal (`Login`, `License`, or `PRO`).
 */
export function CommunityAccountBadge() {
  const t = useT();
  const auth = useCommunityAuth();
  const status: EntitlementStatus = auth.entitlementStatus;
  const stateClass =
    auth.accountState === 'pro_active'
      ? 'state-pro'
      : auth.accountState === 'logged_out'
        ? 'state-logged-out'
        : 'state-free';
  const label =
    auth.accountState === 'pro_active'
      ? (auth.activeCoupon?.tier || t('community.badge.pro', 'PRO'))
      : auth.accountState === 'logged_out'
        ? t('community.badge.signIn', 'Login')
        : t('community.badge.label', 'License');

  const showStatusDot =
    auth.accountState !== 'logged_out' ||
    status === 'active' ||
    status === 'offline_grace' ||
    status === 'revoked' ||
    status === 'expired';

  return (
    <button
      type="button"
      className={`toolbar-btn toolbar-quiet toolbar-community-btn status-${status} ${stateClass}`}
      data-testid="toolbar-community-btn"
      onClick={() => communityAuthStore.openModal()}
      data-tooltip={t('community.badge.tooltip', 'TraceX Login — License & Device Activation')}
      aria-label={t('community.badge.tooltip', 'TraceX Login — License & Device Activation')}
    >
      {auth.accountState === 'pro_active' ? (
        <IconShieldCheck size={14} stroke={1.85} />
      ) : auth.accountState === 'signed_in_free' ? (
        <IconKey size={14} stroke={1.85} />
      ) : (
        <IconUserCircle size={14} stroke={1.85} />
      )}
      {showStatusDot && (
        <span className={`toolbar-community-dot status-${status}`} aria-hidden="true" />
      )}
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

  const inlineGisAllowed = platformAdapter.canUseInlineGis();
  const isDesktopApp = auth.runtime === 'desktop' || !inlineGisAllowed;
  const isLoggedOut = auth.accountState === 'logged_out';
  const isSignedInFree = auth.accountState === 'signed_in_free';
  const isProActive = auth.accountState === 'pro_active';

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
    if (!auth.modalOpen || !isLoggedOut || !inlineGisAllowed || !auth.googleClientId) {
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
          width: 320,
        });
        setGisReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [auth.modalOpen, isLoggedOut, inlineGisAllowed, auth.googleClientId]);

  if (!auth.modalOpen) return null;

  const slotDisplayName = (slotType: DeviceSlotType): string =>
    slotType === 'mobile'
      ? t('community.slots.mobileTitle', 'Tablet / Phone')
      : t('community.slots.desktopTitle', 'PC / Desktop');

  const formatErrorMessage = (err: CommunityErrorInfo): string => {
    switch (err.code) {
      case 'WORKER_URL_MISSING':
        return t('community.error.workerMissing', 'Worker URL is not configured. Open Worker & Google setup below.');
      case 'GOOGLE_ID_TOKEN_REQUIRED':
        return t('community.error.googleTokenRequired', 'Please provide a valid Google ID token.');
      case 'INVALID_GOOGLE_ID_TOKEN':
      case 'GOOGLE_TOKEN_CLAIMS_INVALID':
        return t('community.error.googleTokenInvalid', 'Google sign-in token could not be verified.');
      case 'DESKTOP_AUTH_CANCELLED':
        return t('community.error.desktopAuthCancelled', 'Google sign-in in the system browser was cancelled.');
      case 'DESKTOP_AUTH_TIMEOUT':
        return t('community.error.desktopAuthTimeout', 'Desktop Google sign-in timed out. Please try again.');
      case 'DESKTOP_AUTH_UNAVAILABLE':
        return t('community.error.desktopAuthUnavailable', 'Desktop loopback sign-in bridge is unavailable. Use the staging ID token option below.');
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
        return t('community.error.couponRevoked', 'This license or device activation has been revoked.');
      case 'COUPON_EXPIRED':
      case 'ENTITLEMENT_EXPIRED':
        return t('community.error.couponExpired', 'This license or entitlement has expired.');
      case 'MAX_DEVICES_REACHED':
        return t('community.error.maxDevices', 'Maximum device limit reached for this license.');
      case 'SLOT_FULL': {
        const slot = slotDisplayName(err.deviceType || auth.deviceType);
        const label = err.occupiedSlot?.deviceLabel || slot;
        return t(
          'community.error.slotFull',
          'The {slot} slot is already in use by {label}. Release that slot below to activate this device.',
          { slot, label },
        );
      }
      case 'INVALID_DEVICE_TYPE':
        return t('community.error.invalidDeviceType', 'Invalid device category requested.');
      case 'DEVICE_MISMATCH':
        return t('community.error.deviceMismatch', 'This license token belongs to a different device ID.');
      case 'COUPON_ALREADY_REDEEMED':
        return t('community.error.alreadyRedeemed', 'This license code is already bound to another account.');
      case 'NETWORK_ERROR':
        return t('community.error.network', 'Could not reach the licensing server. Offline grace applies if valid.');
      default:
        return t('community.error.generic', 'Request failed ({code}).', { code: err.code });
    }
  };

  const statusPillText = (): string => {
    if (isProActive) {
      return auth.entitlementStatus === 'offline_grace'
        ? t('community.status.offlineGrace', 'Offline grace')
        : t('community.state.pro', 'PRO Licensed');
    }
    if (isSignedInFree) {
      return t('community.state.free', 'No Active License');
    }
    switch (auth.entitlementStatus) {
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

  const handleDesktopLoopbackSignIn = async () => {
    setSuccessNotice('');
    await communityAuthStore.signInWithDesktopLoopback();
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
      setSuccessNotice(t('community.notice.redeemed', 'License activated for this device.'));
    }
  };

  const handleActivateExistingCoupon = async () => {
    if (!auth.activeCoupon?.code) return;
    setSuccessNotice('');
    const ok = await communityAuthStore.redeemCoupon(auth.activeCoupon.code);
    if (ok) {
      setSuccessNotice(t('community.notice.redeemed', 'License activated for this device.'));
    }
  };

  const handleReleaseSlot = async (slotType: DeviceSlotType) => {
    setSuccessNotice('');
    const wasThisDevice =
      slotType === auth.deviceType &&
      (auth.slots[slotType].device?.deviceId === auth.deviceId || auth.entitlement?.deviceType === slotType);
    const ok = await communityAuthStore.releaseDeviceSlot(slotType);
    if (ok) {
      const slot = slotDisplayName(slotType);
      setSuccessNotice(
        wasThisDevice
          ? t('community.notice.slotReleasedSelf', '{slot} slot released. This device is now signed in as free.', { slot })
          : t('community.notice.slotReleased', '{slot} slot released.', { slot }),
      );
    }
  };

  const handleRefreshSlots = async () => {
    setSuccessNotice('');
    const res = await communityAuthStore.fetchDeviceStatus();
    if (res) {
      setSuccessNotice(t('community.notice.slotsRefreshed', 'Device slots refreshed.'));
    }
  };

  const handleVerifyNow = async () => {
    setSuccessNotice('');
    const res = await communityAuthStore.verifyEntitlement();
    if (res === 'active') {
      setSuccessNotice(t('community.notice.verified', 'License verified online.'));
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

  const validUntilIso = auth.entitlement?.expiresAt ?? auth.activeCoupon?.expiresAt ?? null;
  const daysRemaining =
    auth.entitlement?.daysRemaining ??
    auth.activeCoupon?.daysRemaining ??
    computeDaysRemaining(validUntilIso);

  const shouldShowSlotsCard =
    isProActive ||
    auth.slots.totalActive > 0 ||
    Boolean(auth.activeCoupon) ||
    auth.error?.code === 'SLOT_FULL';

  const renderSlotCard = (slot: DeviceSlotSummary) => {
    const isDesktopSlot = slot.deviceType === 'desktop';
    const occupied = slot.isActive && slot.used > 0;
    const isCurrentDevice = Boolean(slot.device?.deviceId && auth.deviceId && slot.device.deviceId === auth.deviceId);
    const releasingThis = auth.releasingSlot === slot.deviceType;

    return (
      <div
        key={slot.deviceType}
        className={`community-slot-card ${occupied ? 'is-occupied' : 'is-empty'}`}
        data-testid={`community-slot-${slot.deviceType}`}
      >
        <div className="community-slot-head">
          <div className="community-slot-title">
            {isDesktopSlot ? <IconDeviceDesktop size={14} stroke={1.85} /> : <IconDeviceMobile size={14} stroke={1.85} />}
            <span>{slotDisplayName(slot.deviceType)}</span>
          </div>
          <span
            className={`community-slot-pill ${occupied ? 'is-occupied' : 'is-empty'}`}
            data-testid={`community-slot-status-${slot.deviceType}`}
          >
            {occupied
              ? t('community.slots.activeCount', '1/1 Active')
              : t('community.slots.emptyCount', '0/1 Empty')}
          </span>
        </div>

        {occupied && slot.device ? (
          <div className="community-slot-body">
            <div className="community-slot-device">
              <span className="community-slot-label">{slot.device.deviceLabel}</span>
              {isCurrentDevice && (
                <span className="community-self-tag">{t('community.slots.thisDevice', 'This device')}</span>
              )}
            </div>
            <div className="community-slot-meta">
              <code translate="no">{shortFingerprint(slot.device.deviceId)}</code>
              <span>
                {t('community.slots.lastSeen', 'Last seen')}: {formatDateTime(slot.device.lastSeenAt)}
              </span>
            </div>
          </div>
        ) : (
          <p className="community-slot-empty-text">
            {t('community.slots.emptyDesc', 'Available for activation.')}
          </p>
        )}

        <button
          type="button"
          className="community-btn community-btn-slot-release"
          data-testid={`community-release-${slot.deviceType}`}
          disabled={!occupied || auth.busy || releasingThis}
          onClick={() => void handleReleaseSlot(slot.deviceType)}
        >
          <IconTrash size={12} stroke={1.85} />
          <span>
            {releasingThis
              ? t('community.slots.releasing', 'Releasing…')
              : t('community.slots.release', 'Release Slot')}
          </span>
        </button>
      </div>
    );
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
        data-account-state={auth.accountState}
        role="dialog"
        aria-modal="true"
        aria-label={t('community.modal.title', 'TraceX Login')}
      >
        <header className="community-modal-header">
          <div className="community-modal-title-wrap">
            <div className="community-title-row">
              <span className="community-modal-title">
                {t('community.modal.title', 'TraceX Login')}
              </span>
              <span className="community-platform-chip" data-testid="community-platform-chip">
                {isDesktopApp
                  ? t('community.platform.desktop', 'Desktop Installer')
                  : t('community.platform.web', 'WebApp')}
              </span>
            </div>
            <span className="community-modal-subtitle" data-testid="community-modal-subtitle">
              {t('community.modal.subtitle', 'License & Device Activation')}
            </span>
          </div>
          <div className="community-modal-head-right">
            <span
              className={`community-status-pill status-${auth.entitlementStatus}`}
              data-testid="community-status-pill"
            >
              <span className="community-status-dot" aria-hidden="true" />
              <span>{statusPillText()}</span>
            </span>
            <button
              type="button"
              className="community-icon-btn"
              data-testid="community-modal-close"
              onClick={() => communityAuthStore.closeModal()}
              aria-label={t('community.modal.close', 'Close')}
            >
              <IconX size={15} stroke={1.9} />
            </button>
          </div>
        </header>

        <div className="community-modal-body">
          {auth.error && (
            <div className="community-alert is-error" data-testid="community-error-banner" role="alert">
              <IconAlertTriangle size={14} stroke={1.9} />
              <span>{formatErrorMessage(auth.error)}</span>
            </div>
          )}

          {successNotice && !auth.error && (
            <div className="community-alert is-success" data-testid="community-success-banner">
              <IconCheck size={14} stroke={2} />
              <span>{successNotice}</span>
            </div>
          )}

          {/* STATE 1: logged_out */}
          {isLoggedOut && (
            <section className="community-section" data-testid="community-state-logged-out">
              <div className="community-section-head">
                <h4 className="community-section-title">
                  {t('community.signin.heading', 'Technician Sign-In')}
                </h4>
                <p className="community-muted">
                  {isDesktopApp
                    ? t(
                        'community.signin.desktopDesc',
                        'Desktop launcher opens your system browser via a secure local loopback callback instead of file://.',
                      )
                    : t(
                        'community.signin.desc',
                        'Sign in with Google to activate your TraceX license key and sync your PC & Mobile slots.',
                      )}
                </p>
              </div>

              <div className="community-auth-tray">
                {inlineGisAllowed ? (
                  <>
                    {auth.googleClientId && <div ref={gisContainerRef} className="community-gis-slot" />}
                    {!gisReady && (
                      <button
                        type="button"
                        className="community-btn community-btn-primary community-btn-auth"
                        data-testid="community-google-signin-btn"
                        disabled={auth.busy}
                        onClick={handleGooglePrompt}
                      >
                        <IconBrandGoogle size={15} />
                        <span>{t('community.signin.button', 'Sign in with Google')}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <div className="community-desktop-signin-actions">
                    <button
                      type="button"
                      className="community-btn community-btn-primary community-btn-auth"
                      data-testid="community-desktop-google-btn"
                      disabled={auth.busy}
                      onClick={() => void handleDesktopLoopbackSignIn()}
                    >
                      <IconBrandGoogle size={15} />
                      <span>{t('community.signin.desktopButton', 'Sign in with Google (System Browser)')}</span>
                    </button>
                    {auth.busy && (
                      <button
                        type="button"
                        className="community-btn"
                        data-testid="community-desktop-cancel-btn"
                        onClick={() => void platformAdapter.cancelDesktopGoogleSignIn()}
                      >
                        <span>{t('community.signin.cancelDesktop', 'Cancel sign-in')}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isDesktopApp && (
                <p className="community-hint">
                  {t(
                    'community.signin.desktopHint',
                    'Ensure http://localhost and http://localhost:47821 are added to Google OAuth Authorized JavaScript Origins.',
                  )}
                </p>
              )}

              {inlineGisAllowed && gisUnavailable && (
                <p className="community-hint">
                  {t(
                    'community.signin.gisUnavailable',
                    'Google Identity script could not load (offline or blocked). You can paste an ID token below for staging tests.',
                  )}
                </p>
              )}

              <div className="community-disclosure-block">
                <button
                  type="button"
                  className="community-link-subtle"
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
                      className="community-input community-input-mono"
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
              </div>
            </section>
          )}

          {/* STATE 2: signed_in_free */}
          {isSignedInFree && auth.user && (
            <>
              <section className="community-section" data-testid="community-state-signed-in-free">
                <div className="community-account-row">
                  <div className="community-account-id">
                    <div className="community-account-name">{auth.user.name || auth.user.email}</div>
                    <div className="community-account-email" data-testid="community-user-email" translate="no">
                      {auth.user.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="community-btn community-btn-ghost"
                    data-testid="community-logout-inline-btn"
                    onClick={handleLogout}
                  >
                    <IconLogout size={13} stroke={1.85} />
                    <span>{t('community.actions.logoutShort', 'Sign out')}</span>
                  </button>
                </div>

                <div className="community-meta-row">
                  <span>
                    {t('community.device.currentType', 'This device slot')}:{' '}
                    <strong>{slotDisplayName(auth.deviceType)}</strong>
                  </span>
                  <span>
                    {t('community.device.label', 'Device ID')}:{' '}
                    <code data-testid="community-device-fp" translate="no">
                      {shortFingerprint(auth.deviceId)}
                    </code>
                  </span>
                </div>
              </section>

              <section className="community-section">
                <h4 className="community-section-title">
                  <IconKey size={13} stroke={1.9} />
                  <span>{t('community.redeem.heading', 'Activate License Coupon')}</span>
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
                    disabled={auth.busy}
                  />
                  <button
                    type="submit"
                    className="community-btn community-btn-primary"
                    data-testid="community-coupon-submit"
                    disabled={auth.busy || !couponInput.trim()}
                  >
                    {t('community.redeem.button', 'Activate')}
                  </button>
                </form>

                {auth.activeCoupon?.code && (
                  <div className="community-existing-coupon-row">
                    <span className="community-muted">
                      {t('community.coupon.activeLabel', 'Active license')}:{' '}
                      <strong className="community-mono" translate="no">{auth.activeCoupon.code}</strong>
                    </span>
                    <button
                      type="button"
                      className="community-btn"
                      data-testid="community-activate-existing-btn"
                      disabled={auth.busy}
                      onClick={() => void handleActivateExistingCoupon()}
                    >
                      {t('community.pro.activateThisDevice', 'Activate on this device')}
                    </button>
                  </div>
                )}
              </section>
            </>
          )}

          {/* STATE 3: pro_active */}
          {isProActive && auth.user && (
            <section className="community-section community-pro-section" data-testid="community-state-pro-active">
              <div className="community-account-row">
                <div className="community-account-id">
                  <div className="community-pro-heading">
                    <span className="community-pro-badge" data-testid="community-pro-badge" translate="no">
                      {t('community.badge.pro', 'PRO')}
                    </span>
                    <span className="community-account-name">{auth.user.name || auth.user.email}</span>
                  </div>
                  <div className="community-account-email" data-testid="community-user-email" translate="no">
                    {auth.user.email}
                  </div>
                </div>
                <span className="community-meta-tag">
                  {t('community.pro.graceMeta', '{days}d offline grace', { days: auth.gracePeriodDays })}
                </span>
              </div>

              <div className="community-coupon-summary" data-testid="community-active-coupon">
                <div className="community-kv">
                  <span>{t('community.coupon.activeLabel', 'Active license')}</span>
                  <strong translate="no">{auth.entitlement?.code ?? auth.activeCoupon?.code ?? '—'}</strong>
                </div>
                <div className="community-kv">
                  <span>{t('community.coupon.tierLabel', 'Tier')}</span>
                  <strong translate="no">{auth.entitlement?.tier ?? auth.activeCoupon?.tier ?? 'PRO'}</strong>
                </div>
                <div className="community-kv">
                  <span>{t('community.coupon.devicesLabel', 'Devices')}</span>
                  <strong translate="no">
                    {auth.slots.totalActive} / {auth.slots.totalLimit}
                  </strong>
                </div>
                <div className="community-kv">
                  <span>{t('community.coupon.expiresLabel', 'Valid until')}</span>
                  <strong>
                    {formatDate(validUntilIso)}
                    {daysRemaining !== null ? ` · ${t('community.pro.daysLeft', '{days} day(s) left', { days: daysRemaining })}` : ''}
                  </strong>
                </div>
              </div>

              <div className="community-meta-row">
                <span>
                  {t('community.device.label', 'Device ID')}:{' '}
                  <code data-testid="community-device-fp" translate="no">
                    {shortFingerprint(auth.deviceId)}
                  </code>
                </span>
                <span>
                  {t('community.device.lastVerified', 'Last verified')}:{' '}
                  <strong>{formatDate(auth.lastVerifiedAt)}</strong>
                </span>
              </div>
            </section>
          )}

          {/* 2 Device Slot Panels: 1 PC / Desktop + 1 Tablet / Phone */}
          {!isLoggedOut && shouldShowSlotsCard && (
            <section className="community-section" data-testid="community-slots-section">
              <div className="community-slots-header">
                <h4 className="community-section-title">
                  <span>{t('community.slots.heading', 'Device Slots (1 PC + 1 Tablet / Phone)')}</span>
                </h4>
                <button
                  type="button"
                  className="community-link-btn"
                  data-testid="community-slots-refresh-btn"
                  disabled={auth.busy}
                  onClick={() => void handleRefreshSlots()}
                >
                  {t('community.slots.refresh', 'Refresh')}
                </button>
              </div>
              <div className="community-slots-grid">
                {renderSlotCard(auth.slots.desktop)}
                {renderSlotCard(auth.slots.mobile)}
              </div>
            </section>
          )}

          <details className="community-config-details" data-testid="community-config-details">
            <summary>
              <IconSettings size={13} stroke={1.8} />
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

        <footer className="community-modal-footer">
          <div className="community-footer-copy">
            <span className="community-colophon" translate="no">PROFIXER MAJU ENTERPRISE</span>
            <p className="community-footer-note">
              {t('community.footer.isolated', 'Signing out clears only this session. Library files and LOCAL notes in tracex_db are preserved.')}
            </p>
          </div>
          {(auth.entitlementToken || auth.user || auth.sessionToken) && (
            <div className="community-footer-actions">
              {auth.entitlementToken && (
                <button
                  type="button"
                  className="community-btn"
                  data-testid="community-verify-btn"
                  disabled={auth.verifying}
                  onClick={() => void handleVerifyNow()}
                >
                  <IconRefresh size={13} stroke={1.85} />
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
                  <IconLogout size={13} stroke={1.85} />
                  <span>{t('community.actions.logout', 'Sign out / Clear local session')}</span>
                </button>
              )}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
