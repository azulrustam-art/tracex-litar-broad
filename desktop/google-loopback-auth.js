'use strict';
/**
 * Desktop Electron loopback Google Sign-In helper for TraceX Litar Broad.
 *
 * Avoids `file://` OAuth failures by spinning up a temporary HTTP server bound
 * strictly to `127.0.0.1` and opening `http://localhost:<port>/auth/google`
 * in the user's system browser. Never embeds any Google Client Secret.
 */
const crypto = require('crypto');
const http = require('http');
const os = require('os');

const DEFAULT_LOOPBACK_PORT = 47821;
const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_BODY_BYTES = 64 * 1024;

let activeSession = null;

function isPlaceholderClientId(clientId) {
  const normalized = String(clientId ?? '').trim().toLowerCase();
  return (
    !normalized ||
    normalized.includes('your_google_oauth_client_id') ||
    normalized.includes('your-google-oauth-client-id')
  );
}

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(String(a ?? ''), 'utf8');
  const bufB = Buffer.from(String(b ?? ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function formatPlatformName(platform) {
  if (platform === 'win32') return 'Windows';
  if (platform === 'darwin') return 'macOS';
  if (platform === 'linux') return 'Linux';
  return String(platform || 'Desktop');
}

function sanitizeHost(hostname) {
  const cleaned = String(hostname || '')
    .replace(/[^\w.\- ]/g, '')
    .trim()
    .slice(0, 48);
  return cleaned || 'PC';
}

/**
 * Return a persisted 64-char SHA-256 desktop device ID plus `deviceType: 'desktop'`
 * and a human-readable label.
 */
function getOrCreateDesktopDeviceInfo({
  loadSettings,
  saveSettings,
  platform = process.platform,
  hostname = os.hostname(),
} = {}) {
  const settings = typeof loadSettings === 'function' ? (loadSettings() || {}) : {};
  let deviceId = typeof settings.communityDeviceId === 'string'
    ? settings.communityDeviceId.trim().toLowerCase()
    : '';

  if (!/^[a-f0-9]{64}$/.test(deviceId)) {
    const seed = [
      'tracex-desktop',
      platform,
      process.arch,
      hostname,
      crypto.randomBytes(16).toString('hex'),
    ].join('|');
    deviceId = crypto.createHash('sha256').update(seed).digest('hex');
    if (typeof saveSettings === 'function') {
      saveSettings({ ...settings, communityDeviceId: deviceId });
    }
  }

  const label = `TraceX Desktop (${formatPlatformName(platform)} · ${sanitizeHost(hostname)})`.slice(0, 120);
  return {
    deviceId,
    deviceType: 'desktop',
    deviceLabel: label,
  };
}

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeJsString(value) {
  return JSON.stringify(String(value ?? ''));
}

function buildAuthPageHtml({ clientId, state, origin }) {
  const safeClientIdJs = escapeJsString(clientId);
  const safeStateJs = escapeJsString(state);
  const safeOriginHtml = escapeHtmlAttr(origin);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>TraceX Litar Broad — Google Sign-In</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Afacad+Flux:wght@600;700&family=Instrument+Sans:wght@400;500;600&family=Source+Code+Pro:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root { color-scheme: dark; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #0E1416;
      color: #DEE3E5;
      font-family: "Instrument Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 20px;
    }
    .card {
      width: min(440px, 100%);
      background: #171D1E;
      border: 1px solid rgba(61, 73, 76, 0.4);
      border-radius: 12px;
      padding: 24px;
      box-shadow: 0 20px 48px rgba(0, 0, 0, 0.5);
    }
    .brand {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.08em;
      color: #4DD7F4;
      margin-bottom: 8px;
      font-family: "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    h1 {
      margin: 0 0 8px;
      font-family: "Afacad Flux", "Instrument Sans", sans-serif;
      font-size: 24px;
      font-weight: 700;
      line-height: 1.15;
    }
    p { margin: 0 0 18px; font-size: 13px; line-height: 1.5; color: #BCC9CD; }
    #g-btn { min-height: 44px; display: flex; justify-content: center; margin-bottom: 14px; }
    .status {
      min-height: 20px;
      font-size: 12.5px;
      margin: 8px 0 14px;
      color: #BCC9CD;
    }
    .status.ok { color: #10B981; }
    .status.err { color: #FFB4AB; }
    .actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .origin { font-size: 11px; color: #869397; font-family: "Source Code Pro", ui-monospace, monospace; }
    button.cancel {
      border: 1px solid rgba(61, 73, 76, 0.65);
      background: #1B2122;
      color: #DEE3E5;
      border-radius: 8px;
      padding: 7px 14px;
      font-family: "Instrument Sans", sans-serif;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms cubic-bezier(0.2, 0, 0, 1), border-color 120ms cubic-bezier(0.2, 0, 0, 1);
    }
    button.cancel:hover { background: #252B2D; border-color: #869397; }
  </style>
  <script src="https://accounts.google.com/gsi/client" async defer></script>
</head>
<body>
  <main class="card">
    <div class="brand">TRACEX LITAR BROAD · PROFIXER MAJU ENTERPRISE</div>
    <h1>Sign in to Desktop App</h1>
    <p>Continue with your Google account to link your TraceX Desktop slot. Once verified, you can close this browser tab.</p>
    <div id="g-btn"></div>
    <div id="status" class="status">Loading Google Identity Services…</div>
    <div class="actions">
      <span class="origin">${safeOriginHtml}</span>
      <button type="button" class="cancel" id="cancel-btn">Cancel</button>
    </div>
  </main>
  <script>
    (function () {
      const CLIENT_ID = ${safeClientIdJs};
      const STATE = ${safeStateJs};
      const statusEl = document.getElementById('status');
      const setStatus = (msg, cls) => {
        statusEl.textContent = msg;
        statusEl.className = 'status' + (cls ? ' ' + cls : '');
      };

      document.getElementById('cancel-btn').addEventListener('click', () => {
        fetch('/auth/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: STATE }),
        }).finally(() => {
          setStatus('Sign-in cancelled. You may close this tab.', 'err');
        });
      });

      function onCredential(resp) {
        if (!resp || !resp.credential) {
          setStatus('Google did not return an ID token.', 'err');
          return;
        }
        setStatus('Sending verification to TraceX Desktop…', '');
        fetch('/auth/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: STATE, idToken: resp.credential }),
        })
          .then((r) => r.json().then((d) => ({ ok: r.ok, data: d })))
          .then(({ ok, data }) => {
            if (!ok || !data.ok) {
              setStatus('Sign-in failed: ' + (data && data.error ? data.error : 'UNKNOWN'), 'err');
              return;
            }
            setStatus('Signed in! Returning to TraceX Desktop. You can close this tab.', 'ok');
          })
          .catch(() => {
            setStatus('Could not reach TraceX Desktop callback.', 'err');
          });
      }

      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        if (window.google && window.google.accounts && window.google.accounts.id) {
          clearInterval(timer);
          window.google.accounts.id.initialize({ client_id: CLIENT_ID, callback: onCredential });
          window.google.accounts.id.renderButton(document.getElementById('g-btn'), {
            theme: 'filled_black',
            size: 'large',
            text: 'signin_with',
            shape: 'rectangular',
            width: 280,
          });
          setStatus('Ready. Choose your Google account above.', '');
        } else if (tries > 50) {
          clearInterval(timer);
          setStatus('Could not load Google Sign-In script. Check internet connection or firewall.', 'err');
        }
      }, 150);
    })();
  </script>
</body>
</html>`;
}

function readJsonRequest(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve(null);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * Cancel any active desktop loopback Google auth session and close its server.
 */
function cancelLoopbackGoogleAuth() {
  if (activeSession) {
    const s = activeSession;
    activeSession = null;
    s.finish({ ok: false, error: 'DESKTOP_AUTH_CANCELLED' });
  }
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

/**
 * Start a loopback HTTP server on 127.0.0.1 for Google Identity sign-in
 * in the user's system browser (never uses `file://`).
 */
async function startLoopbackGoogleAuth({
  clientId,
  openExternal,
  port = DEFAULT_LOOPBACK_PORT,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onFocusWindow,
} = {}) {
  const cleanClientId = String(clientId ?? '').trim();
  if (isPlaceholderClientId(cleanClientId)) {
    return { ok: false, error: 'GOOGLE_CLIENT_ID_NOT_CONFIGURED' };
  }

  cancelLoopbackGoogleAuth();

  const state = crypto.randomBytes(24).toString('hex');
  let settled = false;
  let timer = null;
  let loopbackOrigin = '';
  let resolvePromise;

  const resultPromise = new Promise((resolve) => {
    resolvePromise = resolve;
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', loopbackOrigin || 'http://127.0.0.1');

    if (req.method === 'GET' && reqUrl.pathname === '/auth/google') {
      const suppliedState = reqUrl.searchParams.get('state') || '';
      if (!timingSafeMatch(suppliedState, state)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Invalid or expired sign-in state.');
        return;
      }
      const html = buildAuthPageHtml({ clientId: cleanClientId, state, origin: loopbackOrigin });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(html),
      });
      res.end(html);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/auth/callback') {
      const body = await readJsonRequest(req).catch(() => null);
      if (!body || typeof body !== 'object') {
        sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
        return;
      }
      if (!timingSafeMatch(body.state, state)) {
        sendJson(res, 403, { ok: false, error: 'INVALID_STATE' });
        return;
      }
      const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
      if (!idToken) {
        sendJson(res, 400, { ok: false, error: 'GOOGLE_ID_TOKEN_REQUIRED' });
        return;
      }
      sendJson(res, 200, { ok: true });
      finish({ ok: true, idToken, loopbackOrigin });
      try {
        onFocusWindow?.();
      } catch {
        /* ignore focus errors */
      }
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/auth/cancel') {
      const body = await readJsonRequest(req).catch(() => null);
      if (!body || !timingSafeMatch(body.state, state)) {
        sendJson(res, 403, { ok: false, error: 'INVALID_STATE' });
        return;
      }
      sendJson(res, 200, { ok: true });
      finish({ ok: false, error: 'DESKTOP_AUTH_CANCELLED' });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
  });

  function finish(result) {
    if (settled) return;
    settled = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (activeSession && activeSession.server === server) {
      activeSession = null;
    }
    try {
      server.close();
      server.closeIdleConnections?.();
    } catch {
      /* already closed */
    }
    resolvePromise(result);
  }

  let actualPort;
  try {
    actualPort = await listenOnPort(server, port);
  } catch (err) {
    if (err && err.code === 'EADDRINUSE' && port !== 0) {
      actualPort = await listenOnPort(server, 0);
    } else {
      return { ok: false, error: 'LOOPBACK_SERVER_FAILED', detail: err?.message || String(err) };
    }
  }

  loopbackOrigin = `http://localhost:${actualPort}`;
  const authUrl = `${loopbackOrigin}/auth/google?state=${encodeURIComponent(state)}`;
  activeSession = { server, finish, authUrl, loopbackOrigin };

  timer = setTimeout(() => {
    finish({ ok: false, error: 'DESKTOP_AUTH_TIMEOUT' });
  }, timeoutMs);
  timer.unref?.();

  try {
    if (typeof openExternal === 'function') {
      await openExternal(authUrl);
    }
  } catch (err) {
    finish({ ok: false, error: 'OPEN_EXTERNAL_FAILED', detail: err?.message || String(err) });
  }

  return resultPromise;
}

module.exports = {
  DEFAULT_LOOPBACK_PORT,
  getOrCreateDesktopDeviceInfo,
  startLoopbackGoogleAuth,
  cancelLoopbackGoogleAuth,
};
