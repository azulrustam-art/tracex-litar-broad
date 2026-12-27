/**
 * TraceX Auth Worker — Standalone Admin Kupon Panel
 * Self-contained HTML/CSS/JS served from GET /admin on tracex-auth-worker.
 * Zero secrets embedded; zero external CDN dependencies; compatible with strict CSP.
 */

const ADMIN_PANEL_HTML = `<!doctype html>
<html lang="ms">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>TraceX Admin Kupon — Pengurusan Lesen TX-PRO</title>
  <style>
    :root {
      --bg: #0E1416;
      --lowest: #090F11;
      --low: #171D1E;
      --surface: #1B2122;
      --high: #252B2D;
      --highest: #303638;
      --border: #3D494C;
      --border-soft: rgba(61, 73, 76, 0.55);
      --text: #DEE3E5;
      --muted: #BCC9CD;
      --dim: #869397;
      --primary: #4DD7F4;
      --primary-ink: #003640;
      --primary-bg: rgba(77, 215, 244, 0.12);
      --success: #10B981;
      --success-bg: rgba(16, 185, 129, 0.14);
      --warn: #FFB877;
      --warn-bg: rgba(255, 184, 119, 0.12);
      --error: #FFB4AB;
      --error-bg: rgba(255, 180, 171, 0.12);
      --sans: "Instrument Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
      --mono: "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --radius: 8px;
      --radius-lg: 12px;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }

    .hidden { display: none !important; }

    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--low);
      border-bottom: 1px solid var(--border-soft);
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .brand-mark {
      width: 28px;
      height: 28px;
      border-radius: 6px;
      border: 1px solid rgba(77, 215, 244, 0.45);
      background: var(--primary-bg);
      color: var(--primary);
      display: grid;
      place-items: center;
      font-family: var(--mono);
      font-weight: 700;
      font-size: 12px;
      flex-shrink: 0;
    }

    .brand-title {
      font-weight: 700;
      font-size: 15px;
      letter-spacing: 0.01em;
      color: var(--text);
    }

    .brand-sub {
      font-size: 11px;
      color: var(--dim);
      font-family: var(--mono);
    }

    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-family: var(--mono);
      font-weight: 600;
      border: 1px solid var(--border-soft);
      background: var(--surface);
      color: var(--muted);
      white-space: nowrap;
    }

    .pill.ok {
      color: var(--success);
      background: var(--success-bg);
      border-color: rgba(16, 185, 129, 0.4);
    }

    .pill.primary {
      color: var(--primary);
      background: var(--primary-bg);
      border-color: rgba(77, 215, 244, 0.35);
    }

    .pill.warn {
      color: var(--warn);
      background: var(--warn-bg);
      border-color: rgba(255, 184, 119, 0.4);
    }

    .pill.err {
      color: var(--error);
      background: var(--error-bg);
      border-color: rgba(255, 180, 171, 0.4);
    }

    .container {
      max-width: 1180px;
      margin: 0 auto;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .card {
      background: var(--low);
      border: 1px solid var(--border-soft);
      border-radius: var(--radius-lg);
      padding: 16px;
    }

    .gate-wrap {
      min-height: calc(100vh - 60px);
      display: grid;
      place-items: center;
      padding: 24px;
    }

    .gate-card {
      width: 100%;
      max-width: 440px;
      background: var(--low);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 22px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    h1, h2, h3 {
      margin: 0;
      font-weight: 600;
      letter-spacing: -0.01em;
    }

    h1 { font-size: 19px; }
    h2 { font-size: 15px; }
    p { margin: 0; color: var(--muted); }

    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }

    .section-sub {
      font-size: 12px;
      color: var(--dim);
      margin-top: 2px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-width: 0;
    }

    label {
      font-size: 11px;
      font-weight: 600;
      color: var(--muted);
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }

    input, select {
      width: 100%;
      height: 36px;
      padding: 0 10px;
      border-radius: var(--radius);
      border: 1px solid var(--border);
      background: var(--lowest);
      color: var(--text);
      font-family: var(--sans);
      font-size: 13px;
      outline: none;
      transition: border-color 120ms cubic-bezier(0.2, 0, 0, 1);
    }

    input.mono, select.mono {
      font-family: var(--mono);
    }

    input:focus, select:focus {
      border-color: var(--primary);
    }

    .btn {
      height: 36px;
      padding: 0 14px;
      border-radius: var(--radius);
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-family: var(--sans);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
      transition: background 120ms cubic-bezier(0.2, 0, 0, 1), border-color 120ms cubic-bezier(0.2, 0, 0, 1);
    }

    .btn:hover:not(:disabled) {
      background: var(--high);
      border-color: var(--muted);
    }

    .btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .btn-primary {
      background: var(--primary);
      border-color: var(--primary);
      color: var(--primary-ink);
    }

    .btn-primary:hover:not(:disabled) {
      background: #6ee0f7;
      border-color: #6ee0f7;
    }

    .btn-danger {
      color: var(--error);
      background: var(--error-bg);
      border-color: rgba(255, 180, 171, 0.35);
    }

    .btn-danger:hover:not(:disabled) {
      background: rgba(255, 180, 171, 0.22);
      border-color: var(--error);
    }

    .btn-sm {
      height: 28px;
      padding: 0 9px;
      font-size: 11px;
    }

    .notice {
      padding: 9px 12px;
      border-radius: var(--radius);
      font-size: 12px;
      border: 1px solid var(--border-soft);
      background: var(--surface);
      color: var(--muted);
    }

    .notice.err {
      border-color: rgba(255, 180, 171, 0.4);
      background: var(--error-bg);
      color: var(--error);
    }

    .notice.warn {
      border-color: rgba(255, 184, 119, 0.45);
      background: var(--warn-bg);
      color: var(--warn);
    }

    .notice.ok {
      border-color: rgba(16, 185, 129, 0.4);
      background: var(--success-bg);
      color: var(--success);
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 10px;
    }

    .kpi {
      background: var(--surface);
      border: 1px solid var(--border-soft);
      border-radius: var(--radius);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .kpi-label {
      font-size: 11px;
      color: var(--dim);
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .kpi-value {
      font-family: var(--mono);
      font-size: 20px;
      font-weight: 700;
      color: var(--text);
    }

    .kpi-value.accent { color: var(--primary); }
    .kpi-value.ok { color: var(--success); }

    .gen-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 10px;
      align-items: end;
    }

    .gen-grid .span-2 { grid-column: span 2; }
    .gen-grid .span-4 { grid-column: span 4; }

    .minted-card {
      border-color: rgba(255, 184, 119, 0.45);
      background: var(--surface);
    }

    .minted-list {
      margin-top: 10px;
      display: grid;
      gap: 6px;
    }

    .minted-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 10px;
      background: var(--lowest);
      border: 1px solid var(--border-soft);
      border-radius: var(--radius);
    }

    .minted-code {
      font-family: var(--mono);
      font-size: 13px;
      font-weight: 600;
      color: var(--primary);
      letter-spacing: 0.04em;
      word-break: break-all;
    }

    .minted-meta {
      font-family: var(--mono);
      font-size: 11px;
      color: var(--dim);
    }

    .filters-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }

    .filters-bar input[type="search"] {
      flex: 1 1 220px;
      max-width: 340px;
    }

    .filters-bar select {
      width: auto;
      min-width: 145px;
    }

    .table-wrap {
      overflow-x: auto;
      border: 1px solid var(--border-soft);
      border-radius: var(--radius);
      background: var(--lowest);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      min-width: 820px;
    }

    th {
      text-align: left;
      padding: 9px 10px;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--dim);
      background: var(--surface);
      border-bottom: 1px solid var(--border-soft);
      white-space: nowrap;
    }

    td {
      padding: 9px 10px;
      border-bottom: 1px solid rgba(61, 73, 76, 0.35);
      vertical-align: middle;
    }

    tr:last-child td { border-bottom: none; }
    tr:hover td { background: rgba(37, 43, 45, 0.45); }

    .mono { font-family: var(--mono); }
    .code-cell {
      font-family: var(--mono);
      font-weight: 600;
      color: var(--text);
      white-space: nowrap;
    }
    .hash-sub {
      display: block;
      font-size: 10px;
      font-weight: 400;
      color: var(--dim);
      margin-top: 2px;
    }

    .slot-group {
      display: flex;
      gap: 5px;
      flex-wrap: nowrap;
    }

    .slot-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
      border-radius: 5px;
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 600;
      border: 1px solid var(--border-soft);
      background: var(--surface);
      color: var(--dim);
      white-space: nowrap;
    }

    .slot-chip.used {
      color: var(--success);
      border-color: rgba(16, 185, 129, 0.4);
      background: var(--success-bg);
    }

    .empty-state {
      padding: 26px 16px;
      text-align: center;
      color: var(--dim);
      font-size: 13px;
    }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(9, 15, 17, 0.78);
      display: grid;
      place-items: center;
      padding: 20px;
      z-index: 50;
    }

    .modal-card {
      width: 100%;
      max-width: 420px;
      background: var(--low);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 4px;
    }

    .toast-bar {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 60;
      padding: 9px 14px;
      border-radius: var(--radius);
      border: 1px solid rgba(16, 185, 129, 0.45);
      background: var(--low);
      color: var(--success);
      font-size: 12px;
      font-weight: 600;
    }

    @media (max-width: 960px) {
      .kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .gen-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .gen-grid .span-2, .gen-grid .span-4 { grid-column: span 2; }
    }

    @media (max-width: 560px) {
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .gen-grid { grid-template-columns: 1fr; }
      .gen-grid .span-2, .gen-grid .span-4 { grid-column: span 1; }
      .container { padding: 12px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">TX</div>
      <div>
        <div class="brand-title">TraceX Admin Kupon</div>
        <div class="brand-sub">tracex-auth-worker · SHA-256 D1</div>
      </div>
    </div>
    <div class="topbar-actions">
      <span class="pill primary" id="slot-policy-pill">1 PC + 1 Tablet/HP</span>
      <button type="button" class="btn btn-sm hidden" id="lock-btn" data-testid="admin-lock-btn">Kunci Panel</button>
    </div>
  </header>

  <main id="auth-gate" class="gate-wrap">
    <form class="gate-card" id="login-form">
      <div>
        <h1>Akses Pentadbir</h1>
        <p style="margin-top:4px;font-size:12px;">Masukkan <code>ADMIN_API_KEY</code> Worker untuk menjana, menyemak, dan membatalkan kod lesen <code>TX-PRO-...</code>. Kunci hanya disimpan dalam <code>sessionStorage</code> pelayar ini.</p>
      </div>
      <div class="field">
        <label for="admin-key-input">ADMIN_API_KEY</label>
        <input id="admin-key-input" data-testid="admin-key-input" class="mono" type="password" autocomplete="off" placeholder="Masukkan kunci admin..." required />
      </div>
      <div id="gate-error" class="notice err hidden" role="alert"></div>
      <button type="submit" class="btn btn-primary" id="unlock-btn" data-testid="admin-unlock-btn">Buka Panel Admin</button>
      <div class="notice" style="font-size:11px;">
        Storan selamat: kod kupon disimpan sebagai <strong>hash SHA-256</strong> dalam D1, bukan plaintext. Panel ini terasing daripada bundle WebApp &amp; Installer <code>.exe</code>.
      </div>
    </form>
  </main>

  <main id="admin-app" class="container hidden">
    <section class="kpi-grid" aria-label="Ringkasan Kupon">
      <div class="kpi"><span class="kpi-label">Jumlah Kupon</span><span class="kpi-value" id="kpi-total">0</span></div>
      <div class="kpi"><span class="kpi-label">Aktif</span><span class="kpi-value ok" id="kpi-active">0</span></div>
      <div class="kpi"><span class="kpi-label">Belum Tebus</span><span class="kpi-value accent" id="kpi-unredeemed">0</span></div>
      <div class="kpi"><span class="kpi-label">Ditebus</span><span class="kpi-value" id="kpi-redeemed">0</span></div>
      <div class="kpi"><span class="kpi-label">Slot PC Aktif</span><span class="kpi-value" id="kpi-desktop">0</span></div>
      <div class="kpi"><span class="kpi-label">Slot HP/Tablet</span><span class="kpi-value" id="kpi-mobile">0</span></div>
    </section>

    <section class="card">
      <div class="section-head">
        <div>
          <h2>Jana Kupon Baharu</h2>
          <div class="section-sub">Kod dijana secara kriptografi; hanya hash SHA-256 + pratonton bertopeng disimpan dalam D1.</div>
        </div>
        <span class="pill ok">Polisi: 1 PC + 1 HP/Tablet</span>
      </div>
      <form id="generate-form" class="gen-grid">
        <div class="field">
          <label for="gen-prefix">Prefix</label>
          <input id="gen-prefix" class="mono" type="text" value="TX-PRO" maxlength="12" required />
        </div>
        <div class="field">
          <label for="gen-tier">Tier</label>
          <select id="gen-tier">
            <option value="PRO" selected>PRO</option>
            <option value="COMMUNITY">COMMUNITY</option>
          </select>
        </div>
        <div class="field">
          <label for="gen-count">Kuantiti</label>
          <input id="gen-count" class="mono" type="number" min="1" max="100" value="1" required />
        </div>
        <div class="field">
          <label for="gen-entitlement-days">Tempoh Lesen (Hari)</label>
          <input id="gen-entitlement-days" class="mono" type="number" min="1" max="365" value="14" required />
        </div>
        <div class="field">
          <label for="gen-expires-days">Tamat Kupon (Hari)</label>
          <input id="gen-expires-days" class="mono" type="number" min="1" max="3650" value="14" placeholder="Opsyenal" />
        </div>
        <div class="field">
          <label for="gen-max-devices">Had Peranti</label>
          <select id="gen-max-devices">
            <option value="2" selected>2 (1 PC + 1 HP)</option>
            <option value="1">1 (PC sahaja)</option>
          </select>
        </div>
        <div class="field span-4">
          <label for="gen-note">Nota (Opsyenal)</label>
          <input id="gen-note" type="text" maxlength="500" placeholder="Contoh: Batch kedai / pelanggan Disember" />
        </div>
        <div class="field span-2">
          <label>&nbsp;</label>
          <button type="submit" class="btn btn-primary" id="gen-submit-btn" data-testid="gen-submit-btn">Jana Kod Kupon</button>
        </div>
      </form>
      <div id="gen-error" class="notice err hidden" style="margin-top:10px;" role="alert"></div>
    </section>

    <section id="minted-card" class="card minted-card hidden" data-testid="minted-card">
      <div class="section-head" style="margin-bottom:8px;">
        <div>
          <h2>Kod Baharu (Sekali Papar)</h2>
          <div class="section-sub" id="minted-summary"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="copy-all-btn">Salin Semua</button>
          <button type="button" class="btn btn-sm" id="download-csv-btn">Muat Turun CSV</button>
          <button type="button" class="btn btn-sm" id="dismiss-minted-btn">Tutup</button>
        </div>
      </div>
      <div class="notice warn">
        Disimpan sebagai <strong>hash SHA-256</strong> dalam D1 — kod penuh hanya dipaparkan sekali ini. Salin atau muat turun CSV sebelum memuat semula halaman.
      </div>
      <div id="minted-list" class="minted-list"></div>
    </section>

    <section class="card">
      <div class="section-head">
        <div>
          <h2>Senarai Kupon D1</h2>
          <div class="section-sub">Memaparkan pratonton bertopeng &amp; status slot masa nyata (tiada kod plaintext disimpan atau dikembalikan).</div>
        </div>
        <button type="button" class="btn btn-sm" id="refresh-btn">Muat Semula</button>
      </div>
      <div class="filters-bar">
        <input id="filter-q" type="search" placeholder="Cari pratonton kod, e-mel, nota, atau tier..." />
        <select id="filter-status" aria-label="Tapis status">
          <option value="ALL">Status: Semua</option>
          <option value="ACTIVE">Aktif</option>
          <option value="REVOKED">Dibatalkan</option>
        </select>
        <select id="filter-redeemed" aria-label="Tapis tebusan">
          <option value="all">Tebusan: Semua</option>
          <option value="false">Belum Tebus</option>
          <option value="true">Ditebus</option>
        </select>
      </div>
      <div id="list-error" class="notice err hidden" style="margin-bottom:10px;" role="alert"></div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Kod (Bertopeng)</th>
              <th>Tier / Lesen</th>
              <th>Status</th>
              <th>Slot Peranti</th>
              <th>Pengguna</th>
              <th>Tamat Kupon</th>
              <th>Nota</th>
              <th style="text-align:right;">Tindakan</th>
            </tr>
          </thead>
          <tbody id="coupons-tbody">
            <tr><td colspan="8" class="empty-state">Memuatkan senarai kupon…</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>

  <div id="revoke-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="revoke-title">
    <form id="revoke-form" class="modal-card">
      <h3 id="revoke-title">Batalkan Kupon</h3>
      <p style="font-size:12px;">Kupon <strong class="mono" id="revoke-target-label"></strong> akan dibatalkan bersama semua peranti aktif (slot PC &amp; HP/Tablet).</p>
      <div class="field">
        <label for="revoke-reason-input">Sebab (Opsyenal)</label>
        <input id="revoke-reason-input" type="text" maxlength="300" placeholder="Contoh: Tamat tempoh / refund / tukar akaun" />
      </div>
      <div id="revoke-error" class="notice err hidden" role="alert"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-sm" id="revoke-cancel-btn">Kembali</button>
        <button type="submit" class="btn btn-sm btn-danger" id="revoke-confirm-btn" data-testid="revoke-confirm-btn">Sahkan Batal</button>
      </div>
    </form>
  </div>

  <div id="toast" class="toast-bar hidden" role="status"></div>

  <script>
    (() => {
      const STORAGE_KEY = 'tracex_admin_key';
      let adminKey = '';
      let lastMinted = [];
      let pendingRevoke = null;
      let searchTimer = null;
      let toastTimer = null;

      const $ = (id) => document.getElementById(id);
      const authGate = $('auth-gate');
      const adminApp = $('admin-app');
      const lockBtn = $('lock-btn');

      function esc(v) {
        return String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function showError(el, msg) {
        if (!msg) {
          el.textContent = '';
          el.classList.add('hidden');
          return;
        }
        el.textContent = msg;
        el.classList.remove('hidden');
      }

      function showToast(msg) {
        const el = $('toast');
        el.textContent = msg;
        el.classList.remove('hidden');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
      }

      function fmtDate(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        return d.toISOString().slice(0, 10);
      }

      function csvCell(v) {
        if (v === null || v === undefined) return '';
        let s = String(v);
        if (/^[=+\\-@\\t\\r]/.test(s)) s = "'" + s;
        if (/[",\\r\\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
        return s;
      }

      async function api(path, options = {}) {
        const headers = new Headers(options.headers || {});
        headers.set('x-admin-key', adminKey);
        if (options.body && !headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        const res = await fetch(path, { ...options, headers });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = new Error(data.error || ('HTTP_' + res.status));
          err.status = res.status;
          throw err;
        }
        return data;
      }

      function setUnlocked(unlocked) {
        authGate.classList.toggle('hidden', unlocked);
        adminApp.classList.toggle('hidden', !unlocked);
        lockBtn.classList.toggle('hidden', !unlocked);
      }

      function lockPanel(msg = '') {
        adminKey = '';
        lastMinted = [];
        try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
        $('admin-key-input').value = '';
        $('minted-card').classList.add('hidden');
        $('minted-list').innerHTML = '';
        setUnlocked(false);
        showError($('gate-error'), msg);
      }

      function renderSummary(s) {
        $('kpi-total').textContent = String(s?.total ?? 0);
        $('kpi-active').textContent = String(s?.active ?? 0);
        $('kpi-unredeemed').textContent = String(s?.unredeemed ?? 0);
        $('kpi-redeemed').textContent = String(s?.redeemed ?? 0);
        $('kpi-desktop').textContent = String(s?.activeDesktopSlots ?? 0);
        $('kpi-mobile').textContent = String(s?.activeMobileSlots ?? 0);
      }

      function statusBadge(eff) {
        if (eff === 'REVOKED') return '<span class="pill err">DIBATALKAN</span>';
        if (eff === 'EXPIRED') return '<span class="pill warn">TAMAT</span>';
        return '<span class="pill ok">AKTIF</span>';
      }

      function slotBadge(label, slot) {
        const used = Number(slot?.used ?? 0);
        const limit = Number(slot?.limit ?? 1);
        const devLabel = slot?.device?.deviceLabel || (used ? 'Aktif' : 'Kosong');
        return '<span class="slot-chip' + (used > 0 ? ' used' : '') + '" title="' + esc(label + ': ' + devLabel) + '">' +
          esc(label) + ' ' + used + '/' + limit + '</span>';
      }

      function renderRows(coupons) {
        const tbody = $('coupons-tbody');
        if (!Array.isArray(coupons) || coupons.length === 0) {
          tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Tiada kupon sepadan dengan penapis semasa.</td></tr>';
          return;
        }
        tbody.innerHTML = coupons.map((c) => {
          const codeLabel = c.codePreview || c.code || 'TX-PRO-••••';
          const hashHint = c.codeHashPrefix ? 'sha256:' + c.codeHashPrefix + '…' : 'legasi';
          const daysInfo = (c.entitlementDays ?? 14) + ' hari';
          const userHtml = c.redeemedByEmail
            ? '<span class="mono">' + esc(c.redeemedByEmail) + '</span><span class="hash-sub">Ditebus ' + esc(fmtDate(c.redeemedAt)) + '</span>'
            : '<span style="color:var(--dim);">Belum tebus</span>';
          const expHtml = c.expiresAt
            ? '<span class="mono">' + esc(fmtDate(c.expiresAt)) + '</span><span class="hash-sub">Baki ' + esc(c.daysRemaining ?? 0) + ' hari</span>'
            : '<span style="color:var(--dim);">Tiada had</span>';
          const noteHtml = c.notes ? esc(c.notes) : '<span style="color:var(--dim);">—</span>';
          const actionHtml = c.status === 'REVOKED'
            ? '<span style="color:var(--dim);font-size:11px;">Dibatalkan</span>'
            : '<button type="button" class="btn btn-sm btn-danger" data-revoke-id="' + esc(c.id) + '" data-revoke-label="' + esc(codeLabel) + '">Batal</button>';

          return '<tr>' +
            '<td class="code-cell">' + esc(codeLabel) + '<span class="hash-sub">' + esc(hashHint) + '</span></td>' +
            '<td><span class="pill primary">' + esc(c.tier) + '</span><span class="hash-sub mono">' + esc(daysInfo) + ' · max ' + esc(c.maxDevices) + '</span></td>' +
            '<td>' + statusBadge(c.effectiveStatus || c.status) + '</td>' +
            '<td><div class="slot-group">' + slotBadge('PC', c.slots?.desktop) + slotBadge('HP', c.slots?.mobile) + '</div></td>' +
            '<td>' + userHtml + '</td>' +
            '<td>' + expHtml + '</td>' +
            '<td style="max-width:210px;word-break:break-word;">' + noteHtml + '</td>' +
            '<td style="text-align:right;">' + actionHtml + '</td>' +
          '</tr>';
        }).join('');
      }

      async function loadCoupons({ checkOnly = false } = {}) {
        showError($('list-error'), '');
        const params = new URLSearchParams();
        if (checkOnly) {
          params.set('limit', '1');
        } else {
          params.set('limit', '100');
          const status = $('filter-status').value;
          const redeemed = $('filter-redeemed').value;
          const q = $('filter-q').value.trim();
          if (status && status !== 'ALL') params.set('status', status);
          if (redeemed && redeemed !== 'all') params.set('redeemed', redeemed);
          if (q) params.set('q', q);
        }
        const data = await api('/admin/coupons?' + params.toString());
        if (!checkOnly) {
          renderSummary(data.summary);
          renderRows(data.coupons);
        }
        return data;
      }

      function renderMinted(coupons) {
        lastMinted = coupons;
        if (!coupons.length) {
          $('minted-card').classList.add('hidden');
          return;
        }
        $('minted-summary').textContent = coupons.length + ' kod baharu · tempoh lesen ' + (coupons[0].entitlementDays ?? 14) + ' hari · had ' + (coupons[0].maxDevices ?? 2) + ' peranti';
        $('minted-list').innerHTML = coupons.map((c, idx) =>
          '<div class="minted-row">' +
            '<div>' +
              '<div class="minted-code">' + esc(c.code) + '</div>' +
              '<div class="minted-meta">' + esc(c.tier) + ' · ' + esc(c.entitlementDays) + ' hari · tamat: ' + esc(fmtDate(c.expiresAt)) + '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-sm" data-copy-idx="' + idx + '">Salin</button>' +
          '</div>',
        ).join('');
        $('minted-card').classList.remove('hidden');
      }

      async function copyText(text, label) {
        try {
          await navigator.clipboard.writeText(text);
          showToast(label);
        } catch {
          showToast('Sila salin kod secara manual.');
        }
      }

      $('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const key = $('admin-key-input').value.trim();
        if (!key) return;
        adminKey = key;
        const btn = $('unlock-btn');
        btn.disabled = true;
        showError($('gate-error'), '');
        try {
          await loadCoupons({ checkOnly: true });
          try { sessionStorage.setItem(STORAGE_KEY, adminKey); } catch {}
          setUnlocked(true);
          await loadCoupons();
        } catch (err) {
          adminKey = '';
          const msg = err.status === 401
            ? 'ADMIN_API_KEY tidak sah atau ditolak oleh Worker.'
            : 'Gagal menyambung ke Worker (' + err.message + ').';
          showError($('gate-error'), msg);
        } finally {
          btn.disabled = false;
        }
      });

      lockBtn.addEventListener('click', () => lockPanel());

      $('generate-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        showError($('gen-error'), '');
        const btn = $('gen-submit-btn');
        btn.disabled = true;
        try {
          const payload = {
            prefix: $('gen-prefix').value.trim() || 'TX-PRO',
            tier: $('gen-tier').value,
            count: Number.parseInt($('gen-count').value, 10) || 1,
            entitlementDays: Number.parseInt($('gen-entitlement-days').value, 10) || 14,
            maxDevices: Number.parseInt($('gen-max-devices').value, 10) || 2,
            notes: $('gen-note').value.trim() || undefined,
          };
          const expRaw = $('gen-expires-days').value.trim();
          if (expRaw) payload.expiresInDays = Number.parseInt(expRaw, 10);

          const data = await api('/admin/coupons/generate', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          renderMinted(Array.isArray(data.coupons) ? data.coupons : []);
          $('gen-note').value = '';
          showToast('Berjaya menjana ' + data.count + ' kod kupon.');
          await loadCoupons();
        } catch (err) {
          if (err.status === 401) {
            lockPanel('Sesi admin ditolak. Sila masukkan semula ADMIN_API_KEY.');
            return;
          }
          showError($('gen-error'), 'Gagal menjana kupon: ' + err.message);
        } finally {
          btn.disabled = false;
        }
      });

      $('minted-list').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-copy-idx]');
        if (!btn) return;
        const item = lastMinted[Number(btn.getAttribute('data-copy-idx'))];
        if (item?.code) void copyText(item.code, 'Kod disalin.');
      });

      $('copy-all-btn').addEventListener('click', () => {
        if (!lastMinted.length) return;
        void copyText(lastMinted.map((c) => c.code).join('\\n'), 'Semua kod disalin.');
      });

      $('download-csv-btn').addEventListener('click', () => {
        if (!lastMinted.length) return;
        const headers = ['code', 'tier', 'entitlement_days', 'max_devices', 'expires_at', 'notes', 'created_at'];
        const lines = [headers.join(',')];
        for (const c of lastMinted) {
          lines.push([c.code, c.tier, c.entitlementDays, c.maxDevices, c.expiresAt || '', c.notes || '', c.createdAt].map(csvCell).join(','));
        }
        const blob = new Blob([lines.join('\\n') + '\\n'], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'tracex-coupons-' + new Date().toISOString().slice(0, 10) + '.csv';
        a.click();
        URL.revokeObjectURL(url);
      });

      $('dismiss-minted-btn').addEventListener('click', () => {
        lastMinted = [];
        $('minted-list').innerHTML = '';
        $('minted-card').classList.add('hidden');
      });

      $('refresh-btn').addEventListener('click', () => {
        loadCoupons().catch((err) => showError($('list-error'), 'Gagal memuatkan: ' + err.message));
      });
      $('filter-status').addEventListener('change', () => {
        loadCoupons().catch((err) => showError($('list-error'), 'Gagal memuatkan: ' + err.message));
      });
      $('filter-redeemed').addEventListener('change', () => {
        loadCoupons().catch((err) => showError($('list-error'), 'Gagal memuatkan: ' + err.message));
      });
      $('filter-q').addEventListener('input', () => {
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          loadCoupons().catch((err) => showError($('list-error'), 'Gagal memuatkan: ' + err.message));
        }, 250);
      });

      $('coupons-tbody').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-revoke-id]');
        if (!btn) return;
        pendingRevoke = {
          id: btn.getAttribute('data-revoke-id'),
          label: btn.getAttribute('data-revoke-label'),
        };
        $('revoke-target-label').textContent = pendingRevoke.label;
        $('revoke-reason-input').value = '';
        showError($('revoke-error'), '');
        $('revoke-modal').classList.remove('hidden');
        $('revoke-reason-input').focus();
      });

      $('revoke-cancel-btn').addEventListener('click', () => {
        pendingRevoke = null;
        $('revoke-modal').classList.add('hidden');
      });

      $('revoke-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!pendingRevoke) return;
        const btn = $('revoke-confirm-btn');
        btn.disabled = true;
        showError($('revoke-error'), '');
        try {
          const reason = $('revoke-reason-input').value.trim();
          await api('/admin/coupons/revoke', {
            method: 'POST',
            body: JSON.stringify({ couponId: pendingRevoke.id, reason: reason || undefined }),
          });
          pendingRevoke = null;
          $('revoke-modal').classList.add('hidden');
          showToast('Kupon dibatalkan.');
          await loadCoupons();
        } catch (err) {
          showError($('revoke-error'), 'Gagal membatalkan: ' + err.message);
        } finally {
          btn.disabled = false;
        }
      });

      // Auto-resume sessionStorage key if present
      try {
        const saved = sessionStorage.getItem(STORAGE_KEY);
        if (saved) {
          adminKey = saved;
          loadCoupons({ checkOnly: true })
            .then(() => { setUnlocked(true); return loadCoupons(); })
            .catch(() => lockPanel('Kunci admin dalam sesi sudah tidak sah.'));
        }
      } catch {}
    })();
  </script>
</body>
</html>`;

/** Return the standalone Admin Kupon HTML document. */
export function renderAdminPanelHtml() {
  return ADMIN_PANEL_HTML;
}
