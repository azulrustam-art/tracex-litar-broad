import { useRef, useEffect, useState, useCallback, useLayoutEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { MaterialSymbol } from './MaterialSymbol';
import { boardStore } from '../store/board-store';
import { useBoardStore } from '../hooks/useBoardStore';
import { useUpdateStore } from '../hooks/useUpdateStore';
import { showSidebarTab } from './Sidebar.utils';
import { SidebarCycleButton } from './SidebarCycleButton';
import { getAllExtensions, getFileExtension } from '../parsers';
import { fileInputRefs } from '../store/file-inputs';
import { openLibraryFileById, openPdfFiles } from '../store/file-actions';
import { updateStore, fmtVersion } from '../store/update-store';
import { ReleaseNotes } from './ReleaseNotes';
import { DesktopUpdateBadge } from './DesktopUpdateBadge';
import { pdfStore } from '../store/pdf-store';
import { databankStore, isElectron, type DatabankFile } from '../store/databank-store';
import { log } from '../store/log-store';
import { isLiteBuild, isOfflineBuild } from '../store/build-mode';
import { useT } from '../i18n/react';

/** Touch-first device (tablet). Evaluated once — the primary pointer of a
 *  device does not change while the page is open. */
const COARSE_POINTER = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && window.matchMedia('(pointer: coarse)').matches;
import { setLibrarySearch } from '../panels/LibraryPanel';
import { countInBoardTab, countInPdf, findInBoardTab, findInPdf } from '../store/cross-target-search';
import { SearchScopeBadge, type SearchScope } from './SearchScopeBadge';
import { isTwoWindowMode, toggleTwoWindowMode, onTwoWindowModeChange } from '../store/two-window-mode';
import { ensureMicroscopePanel, ensurePanicWorkspacePanel } from '../store/dockview-api';
import { CommunityAccountBadge } from './CommunityAccountModal';
import { uiZoom } from '../store/ui-zoom';
import { themeStore, themeDisplayName } from '../store/themes';
import { BRAND_NAME, BRAND_SHORT, BRAND_SUBTITLE, UPSTREAM_NAME, UPSTREAM_URL } from '../brand';

declare const __APP_VERSION__: string;

/** Display a version string with exactly one leading `v`. The backend's
 *  Version (release.sh tag, e.g. "v0.31.18") already carries the prefix, so
 *  the old `v${state.current_version}` rendered "vv0.31.18". Non-numeric
 *  builds like "dev" are shown verbatim (no spurious "vdev"). */

/** Hosted lite build only: download the single self-contained offline copy
 *  (tracex-litar-broad-lite.html). Sits in the top-right slot where the
 *  self-update badge lives on the backend build. */
function DownloadOfflineButton() {
  const t = useT();
  return (
    <a
      className="toolbar-btn"
      href="./tracex-litar-broad-offline.html"
      download="tracex-litar-broad-offline.html"
      data-testid="download-offline"
      title={t('toolbar.offlineCopy.title', 'Download TraceX Litar Broad as a single offline HTML file — save it to your computer and open it in any browser, no internet needed.')}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, textDecoration: 'none' }}
    >
      <MaterialSymbol name="download" size={16} />
      {t('toolbar.offlineCopy.label', 'Offline copy')}
    </a>
  );
}

/** Top-bar quick theme switcher popover. */
function ThemeBadge() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const activeId = useSyncExternalStore(
    (cb) => themeStore.subscribe(cb),
    () => themeStore.activeId,
  );
  const themes = themeStore.list();
  const activeTheme = themeStore.activeTheme();
  const activeRef = themeDisplayName(activeTheme);
  const activeLabel = activeRef ? t(activeRef) : activeTheme.label;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="update-badge-wrap" ref={ref}>
      <button
        type="button"
        data-testid="toolbar-theme-btn"
        className={`toolbar-btn toolbar-quiet toolbar-theme-btn${open ? ' active' : ''}`}
        onClick={() => setOpen(v => !v)}
        aria-label={t('settings.tab.theme', 'Theme')}
        aria-expanded={open}
        aria-haspopup="menu"
        data-tooltip={t('settings.tab.theme', 'Theme')}
      >
        <MaterialSymbol name="palette" size={16} />
        <span
          className="toolbar-theme-btn-dot"
          aria-hidden="true"
          style={{ background: activeTheme.ui.accent, borderColor: activeTheme.ui.border }}
        />
        <span className="toolbar-theme-btn-label">{activeLabel}</span>
        <MaterialSymbol name="expand_more" size={15} />
      </button>

      {open && (
        <div className="update-dropdown toolbar-theme-dropdown" data-testid="toolbar-theme-dropdown" role="menu">
          <div className="update-dropdown-header">
            <div className="update-dropdown-header-main">
              <span>{t('settings.tab.theme', 'Theme')}</span>
            </div>
            <button
              type="button"
              className="update-dropdown-close"
              onClick={() => setOpen(false)}
              aria-label={t('settings.tab.theme', 'Theme')}
            >
              ×
            </button>
          </div>
          <div className="toolbar-theme-list">
            {themes.map((th) => {
              const refName = themeDisplayName(th);
              const label = refName ? t(refName) : th.label;
              const isActive = th.id === activeId;
              return (
                <button
                  key={th.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  className={`toolbar-theme-option${isActive ? ' active' : ''}`}
                  data-testid={`toolbar-theme-opt-${th.id}`}
                  onClick={() => {
                    themeStore.setTheme(th.id);
                    setOpen(false);
                  }}
                >
                  <span className="toolbar-theme-swatch" aria-hidden="true">
                    <span style={{ background: th.ui.bgPrimary }} />
                    <span style={{ background: th.ui.bgSecondary }} />
                    <span style={{ background: th.ui.accent }} />
                  </span>
                  <span className="toolbar-theme-option-name">{label}</span>
                  {isActive && <MaterialSymbol name="check" size={15} className="toolbar-theme-check" />}
                </button>
              );
            })}
          </div>
          <div className="toolbar-theme-footer">
            <button
              type="button"
              className="toolbar-theme-settings-link"
              onClick={() => {
                showSidebarTab('settings');
                setOpen(false);
              }}
            >
              {t('home.quick.openSettings', 'Open full Settings →')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Small (i) next to the update badge: project info, license, and AGPL-3.0
 *  upstream attribution. Renders in every build. */
function InfoBadge() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click — same pattern as UpdateBadge.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div className="update-badge-wrap" ref={ref}>
      <button
        data-testid="info-badge"
        className={`toolbar-btn toolbar-info-badge${open ? ' active' : ''}`}
        onClick={() => setOpen(v => !v)}
        title={t('about.button', 'About TraceX Litar Broad')}
        aria-label={t('about.button', 'About TraceX Litar Broad')}
      >
        <MaterialSymbol name="info" size={16} />
      </button>

      {open && (
        <div className="update-dropdown info-dropdown">
          <div className="update-dropdown-header">
            <div className="update-dropdown-header-main info-dropdown-brand-row">
              <img src="./logo.png" alt="" className="info-dropdown-logo" width={20} height={20} />
              <span>{t('about.title', 'TraceX Litar Broad {version}', { version: fmtVersion(__APP_VERSION__) })}</span>
            </div>
            <button className="update-dropdown-close" onClick={() => setOpen(false)} aria-label={t('about.button', 'About TraceX Litar Broad')}>×</button>
          </div>
          <div className="update-dropdown-body info-dropdown-body">
            <p>
              {t('about.intro', 'TraceX Litar Broad is a self-hosted PCB boardview and schematic PDF inspection workbench for board-level repair. Free software under GNU AGPL-3.0 — no accounts, no paywall, no telemetry; your boards stay on your machine.')}
            </p>
            <p className="info-dropdown-author" translate="no">
              {t('about.author', 'Based on BoardRipper by Alexey Lavrov (GNU AGPL-3.0)')}
            </p>
            <div className="info-dropdown-links">
              <a href={UPSTREAM_URL} target="_blank" rel="noopener noreferrer" translate="no">
                {/* i18n: link to the upstream source code repository */ t('about.source', 'Source')} ({UPSTREAM_NAME})
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Dropdown showing release notes + update/download action */
function UpdateBadge({ update }: { update: ReturnType<typeof useUpdateStore> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { state, updating, progress } = update;

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const manifest = state.manifest;
  const isImportant = manifest?.important === true;
  // A mirror is publishing a release this build cannot verify — almost always a
  // rotated signing key, but indistinguishable from a hostile mirror, which is
  // why nothing below is rendered from the manifest itself.
  const unverified = state.signature_mismatch === true && !state.has_update;
  // Release notes for an available update, embedded in the signed manifest.
  // Empty (→ spoiler not shown) when the manifest carries no notes.
  const pendingNotes = (state.has_update && manifest?.notes) ? manifest.notes : '';
  // Notes for the version RUNNING right now. The whole point: after the update
  // lands, has_update flips false and the pending notes go away — this is what
  // keeps "what changed" readable afterwards. Null when we have never seen a
  // manifest for this version (bundle install / dev build).
  const installed = update.installed;

  return (
    <div className="update-badge-wrap" ref={ref}>
      <button
        data-testid="update-badge"
        className={`toolbar-btn toolbar-update-badge${state.has_update ? ' has-update' : ''}${isImportant ? ' is-important' : ''}${unverified ? ' is-unverified' : ''}${updating ? ' is-updating' : ''}`}
        onClick={() => {
          // Mid-update the badge becomes a shortcut to the live progress
          // view: jump straight to the Debug tab instead of opening the
          // dropdown (which would show stale "Update & Restart" actions).
          if (updating) { showSidebarTab('debug'); return; }
          if (!open) updateStore.check();
          setOpen(v => !v);
        }}
        title={updating
          ? t('update.badge.updating', 'Updating — see Debug tab')
          : unverified
            ? t('update.badge.unverified', 'Update available — manual install required (signature not verifiable by this build)')
            : state.has_update
              ? (isImportant
                ? t('update.badge.important', 'Important update: {version}', { version: fmtVersion(state.latest_version) })
                : t('update.badge.available', 'Update available: {version}', { version: fmtVersion(state.latest_version) }))
              : t('update.badge.current', '{version} — click to check', { version: fmtVersion(state.current_version) })}
      >
        {updating
          ? t('update.updating', 'Updating…')
          : state.has_update
            // Alternates between the version on offer and the word for what to
            // do about it. Both sit in one grid cell so the badge keeps a
            // steady width; with reduced motion the word wins, since that is
            // the actionable half and the version is in the tooltip.
            ? (
              // aria-hidden: the two halves would read as one run-together
              // string. The button's title already says it in a sentence.
              <span className="update-badge-swap" aria-hidden="true">
                <span className="swap-version">{fmtVersion(state.latest_version)}</span>
                <span className="swap-word">{/* i18n: alternates with the version number in a narrow toolbar badge; one short word */ t('update.badge.word', 'Update')}</span>
              </span>
            )
            : fmtVersion(state.current_version)}
      </button>

      {open && (
        <div className={`update-dropdown${isImportant && state.has_update ? ' update-dropdown-important' : ''}`}>
          <div className="update-dropdown-header">
            <div className="update-dropdown-header-main">
              <span>{state.has_update ? (isImportant ? t('update.header.important', 'Important update') : t('update.header.available', 'Update available')) : fmtVersion(state.current_version)}</span>
              {state.has_update && <span className="update-dropdown-version-tag">{fmtVersion(manifest?.version || state.latest_version)}</span>}
            </div>
            {isImportant && manifest?.important_reason && (
              <span className="update-dropdown-important-reason">{manifest.important_reason}</span>
            )}
            <button className="update-dropdown-close" onClick={() => setOpen(false)}>x</button>
          </div>

          {pendingNotes && (
            <details className="update-dropdown-notes" data-testid="update-whats-new">
              <summary>{t('update.whatsNew', 'What\'s new in {version}', { version: fmtVersion(manifest?.version || state.latest_version) })}</summary>
              <div className="update-dropdown-body">
                <ReleaseNotes notes={pendingNotes} />
              </div>
            </details>
          )}

          {!state.has_update && !updating && (
            <div className="update-dropdown-body">
              <p>{t('update.latest', 'You are on the latest version.')}</p>
            </div>
          )}

          {updating && progress.length > 0 && (
            <div className="update-dropdown-progress">
              {progress.map((e, i) => (
                <div key={i} className={`update-progress-line update-progress-${e.status}`}>
                  {e.message}
                </div>
              ))}
            </div>
          )}

          {unverified && (
            <div className="update-dropdown-unverified" data-testid="update-unverified">
              <p><b>{t('update.unverified.title', 'Update available — manual install required')}</b></p>
              <p>
                {t('update.unverified.body1', 'A newer release is published, but this build cannot verify its signature, so it will not install it automatically.')}
              </p>
              <p>
                {t('update.unverified.body2', 'This normally means the release signing key has been rotated. Rotating the key is a security measure, and your install only trusts the key it was built with — that refusal is exactly what stops anyone else pushing an update to it.')}
              </p>
              <p>{t('update.unverified.pull', 'To update, pull the new image yourself:')}</p>
              <code translate="no">docker compose pull{'\n'}docker compose up -d</code>
              <p>
                {t('update.unverified.keyBefore', 'Verify the release signing key from your deployment source')}{' '}
                {t('update.unverified.keyAfter', 'before installing it.')}
              </p>
            </div>
          )}

          {state.has_update && (
            <div className="update-dropdown-actions">
              {state.docker_available ? (
                <button
                  className="update-dropdown-btn"
                  disabled={updating}
                  onClick={() => {
                    // Reveal the Debug tab so the operator can watch the
                    // verbose progress log scroll as the orchestrator
                    // pulls images, swaps the container, and restarts.
                    showSidebarTab('debug');
                    updateStore.apply();
                    setOpen(false);
                  }}
                >
                  {updating ? t('update.updating', 'Updating…') : t('update.applyRestart', 'Update & Restart')}
                </button>
              ) : (
                <a
                  className="update-dropdown-btn"
                  href={UPSTREAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('update.download', 'View release source')}
                </a>
              )}
              <div className="update-dropdown-actions-right">
                {state.docker_available && manifest?.notes_url && (
                  <a
                    className="update-dropdown-notes-link"
                    href={manifest.notes_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('update.releaseNotes', 'Release notes ↗')}
                  </a>
                )}
                <span className="update-dropdown-version">
                  {fmtVersion(state.current_version)} &#8594; {fmtVersion(state.latest_version)}
                </span>
              </div>
            </div>
          )}

          {/* What the version you are RUNNING brought. Sits below the actions
              and carries its own version in the summary, so it can never be
              mistaken for the pending release's notes above. */}
          {installed && !updating && (
            <details className="update-dropdown-notes" data-testid="update-installed-notes">
              <summary>
                {t('update.whatsNew', 'What\'s new in {version}', { version: fmtVersion(installed.version) })}
                {state.has_update && <span className="update-dropdown-yours">{/* i18n: marks the installed version in a list of releases; keep the leading space and the dot */ t('update.whatsNew.yours', ' · yours')}</span>}
              </summary>
              <div className="update-dropdown-body">
                <ReleaseNotes notes={installed.notes} />
                {installed.notes_url && (
                  <a
                    className="update-dropdown-notes-link"
                    href={installed.notes_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('update.fullReleaseNotes', 'Full release notes ↗')}
                  </a>
                )}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

interface SearchResult { label: string; count: number; action: () => void; group: string }

/** Library files listed under the Library row before the "more" spoiler. */
const LIBRARY_HITS_SHOWN = 5;
/** Rows the spoiler may add; past that the Library panel is the list. */
const LIBRARY_HITS_CAP = 50;

/** The Library panel's own metadata filter (file name, board number,
 *  manufacturer, model), ranked so a board-number hit or a name that starts
 *  with the query comes first. Same predicate as the count the Library row
 *  shows, so the rows and the number agree. */
function libraryHitsFor(ql: string): DatabankFile[] {
  const hits: { f: DatabankFile; rank: number }[] = [];
  const rows = Array.isArray(databankStore.files) ? databankStore.files : [];
  for (const f of rows) {
    if (!f) continue;
    const name = (f.filename ?? '').toLowerCase();
    const bn = (f.board_number ?? '').toLowerCase();
    const mfr = (f.manufacturer ?? '').toLowerCase();
    const model = (f.model ?? '').toLowerCase();
    let rank: number;
    if (bn && bn === ql) rank = 0;
    else if ((bn && bn.includes(ql)) || name.startsWith(ql)) rank = 1;
    else if (name.includes(ql)) rank = 2;
    else if (mfr.includes(ql) || model.includes(ql)) rank = 3;
    else continue;
    hits.push({ f, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || (a.f.filename ?? '').localeCompare(b.f.filename ?? ''));
  return hits.map(h => h.f);
}

/** Second line of a library row: the board number when the file name does
 *  not already carry it, then the folder. */
function libraryHitSubtitle(f: DatabankFile): string {
  const path = f?.path ?? '';
  const name = f?.filename ?? '';
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const bn = f?.board_number && !name.toLowerCase().includes(f.board_number.toLowerCase())
    ? f.board_number
    : '';
  return [bn, folder].filter(Boolean).join(' · ');
}

/** Open a library file from the dropdown the way a Library row does: it
 *  becomes the selected and most recent file, then the shared open path
 *  (cache first, bound PDFs, PDF panel) takes it. */
function openLibraryHit(f: DatabankFile): void {
  databankStore.selectFile(f.id);
  databankStore.addToHistory(f);
  openLibraryFileById(f.id).catch(err => log.ui.error('Global search: failed to open library file:', err));
}

/** Global search — searches board tabs, open PDFs, and library. Shows per-tab dropdown. */
function GlobalSearch() {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  // Library files matching the query, listed under the Library row. The
  // Library row itself stays: it opens the panel with the whole list.
  const [libraryHits, setLibraryHits] = useState<DatabankFile[]>([]);
  const [libraryExpanded, setLibraryExpanded] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Register search input ref for Cmd+F shortcut. Capture inputRef.current in
  // a local at effect-run time so the cleanup compares against the same
  // element we registered — React 19 may clear the ref before the cleanup
  // fires, which would otherwise leave the stale registration behind.
  useEffect(() => {
    const el = inputRef.current;
    fileInputRefs.search = el;
    return () => { if (fileInputRefs.search === el) fileInputRefs.search = null; };
  }, []);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const runSearch = useCallback((q: string) => {
    const ql = q.toLowerCase().trim();
    if (!ql) { setResults([]); setLibraryHits([]); setOpen(false); return; }

    const items: SearchResult[] = [];

    // Board tabs: count matching parts + nets per tab
    for (const tab of boardStore.tabs) {
      if (!tab.board) continue;
      const count = countInBoardTab(ql, tab.id);
      const label = tab.fileName.replace(/\.[^.]+$/, '');
      items.push({
        label, count, group: 'Board',
        action: () => { findInBoardTab(q, tab.id); },
      });
    }

    // PDF tabs: count matches per open document
    for (const fileName of pdfStore.loadedFileNames) {
      const count = countInPdf(ql, fileName);
      const label = fileName.replace(/\.[^.]+$/, '');
      items.push({
        label, count, group: 'PDF',
        action: () => { findInPdf(q, fileName); },
      });
    }

    // Library: by board_number, filename, manufacturer, model (same filter as LibraryPanel)
    const hits = libraryHitsFor(ql);
    items.push({
      label: /* i18n: group header in the global search results: hits from the file library */ t('search.libraryRow', 'Library'), count: hits.length, group: 'Library',
      action: () => {
        databankStore.setViewMode('metadata');
        showSidebarTab('library');
        setLibrarySearch(q);
      },
    });
    setResults(items);
    setLibraryHits(hits);
    setLibraryExpanded(false);
    setOpen(true);
  }, [t]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setQuery(v);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(v), 250);
  };

  // Group results by category
  const groups = ['Board', 'PDF', 'Library'];
  const libraryRow = results.find(r => r.group === 'Library');
  const shownHits = libraryExpanded ? libraryHits.slice(0, LIBRARY_HITS_CAP) : libraryHits.slice(0, LIBRARY_HITS_SHOWN);

  return (
    <div className="toolbar-search-wrap" ref={wrapRef}>
      <input
        ref={inputRef}
        type="text"
        placeholder={t('search.placeholder', 'Search parts, nets, PDFs, library')}
        className="toolbar-search"
        value={query}
        onChange={handleChange}
        onFocus={() => { if (query.trim()) runSearch(query); }}
        data-testid="search-input"
      />
      {open && query.trim() && results.length > 0 && (
        <div className="toolbar-search-dropdown">
          {groups.map(group => {
            const groupItems = results.filter(r => r.group === group);
            if (groupItems.length === 0) return null;
            return groupItems.map((item, i) => (
              <button
                key={`${group}-${i}`}
                className="toolbar-search-option"
                onClick={() => { setOpen(false); item.action(); }}
              >
                <span className="toolbar-search-label">
                  <SearchScopeBadge scope={group.toLowerCase() as SearchScope} />
                  {item.label}
                </span>
                <span className="toolbar-search-count">{item.count}</span>
              </button>
            ));
          })}
          {shownHits.length > 0 && (
            <div className="toolbar-search-files" data-testid="search-library-files">
              {shownHits.map(f => (
                <button
                  key={f.id}
                  className="toolbar-search-file"
                  data-testid="search-library-file"
                  title={f.path}
                  onClick={() => { setOpen(false); openLibraryHit(f); }}
                >
                  <span className={`library-file-icon ${f.file_type === 'board' ? 'library-icon-board' : 'library-icon-pdf'}`}>
                    {f.file_type === 'board' ? 'B' : 'P'}
                  </span>
                  <span className="toolbar-search-file-text">
                    <span className="toolbar-search-file-name" translate="no">{f.filename}</span>
                    {libraryHitSubtitle(f) && (
                      <span className="toolbar-search-file-sub" translate="no">{libraryHitSubtitle(f)}</span>
                    )}
                  </span>
                </button>
              ))}
              {!libraryExpanded && libraryHits.length > LIBRARY_HITS_SHOWN && (
                <button
                  className="toolbar-search-more"
                  data-testid="search-library-more"
                  onClick={() => setLibraryExpanded(true)}
                >
                  {t('search.more', '{n} more…', { n: libraryHits.length - LIBRARY_HITS_SHOWN })}
                </button>
              )}
              {libraryExpanded && libraryHits.length > LIBRARY_HITS_CAP && libraryRow && (
                <button
                  className="toolbar-search-more"
                  data-testid="search-library-all"
                  onClick={() => { setOpen(false); libraryRow.action(); }}
                >
                  {t('search.showAll', 'Show all {n} in the Library', { n: libraryHits.length })}
                </button>
              )}
            </div>
          )}
          {libraryHits.length === 0 && databankStore.partialIndexEnabled && (
            <div className="toolbar-search-partial-hint" data-testid="search-partial-hint">
              {t('library.partial.globalSearchHint', 'Partial index active — searches cached prefixes only.')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Toolbar() {
  const t = useT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // pdfInputRef removed — single Open button + unified file picker now.
  const { activeTabId } = useBoardStore();
  const [twoWindow, setTwoWindow] = useState(isTwoWindowMode());
  useEffect(() => onTwoWindowModeChange(() => setTwoWindow(isTwoWindowMode())), []);

  const update = useUpdateStore();

  useEffect(() => {
    fileInputRefs.board = fileInputRef.current;
    // Both Open Board and Open PDF shortcuts now route through the unified
    // file input — picker shows boards + PDFs together and the change handler
    // splits them by extension.
    fileInputRefs.pdf = fileInputRef.current;
    return () => { fileInputRefs.board = null; fileInputRefs.pdf = null; };
  }, []);

  const handleFileOpen = () => {
    fileInputRef.current?.click();
  };

  /**
   * Single Open button — accepts both board files and PDFs in the same picker.
   * Splits selected files by extension and routes each to the right loader.
   */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) { e.target.value = ''; return; }
    const all = Array.from(files);
    const pdfs: File[] = [];
    const boards: File[] = [];
    for (const f of all) {
      if (getFileExtension(f.name).toLowerCase() === '.pdf') {
        pdfs.push(f);
      } else {
        boards.push(f);
      }
    }
    if (boards.length > 0) {
      // Reuse the existing FileList-based loader by feeding it just the boards.
      // boardStore.loadFiles wants a FileList — synthesise one via DataTransfer.
      const dt = new DataTransfer();
      for (const f of boards) dt.items.add(f);
      await boardStore.loadFiles(dt.files);
    }
    if (pdfs.length > 0) {
      await openPdfFiles(pdfs, { activeTabId });
    }
    e.target.value = '';
  };

  // Delegated, viewport-clamped tooltip for [data-tooltip] buttons. Replaces a
  // pure-CSS ::after, which couldn't clamp and spilled off-screen for buttons
  // near the toolbar's right/left edge.
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  const showTip = useCallback((e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest('[data-tooltip]') as HTMLElement | null;
    const text = el?.getAttribute('data-tooltip');
    if (!el || !text) return;
    const r = el.getBoundingClientRect();
    const z = uiZoom();
    setTip({ text, x: (r.left + r.width / 2) / z, y: r.bottom / z + 8 });
  }, []);
  const hideTip = useCallback((e: React.MouseEvent) => {
    const from = (e.target as HTMLElement).closest('[data-tooltip]');
    const to = e.relatedTarget instanceof HTMLElement ? e.relatedTarget.closest('[data-tooltip]') : null;
    if (from && from !== to) setTip(null);
  }, []);

  // After render, nudge the tooltip back inside the viewport (horizontal clamp;
  // flip above the button if it would overflow the bottom).
  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!el || !tip) return;
    const pad = 8;
    el.style.left = `${tip.x}px`;
    el.style.top = `${tip.y}px`;
    el.style.transform = 'translateX(-50%)';
    const r = el.getBoundingClientRect();
    const z = uiZoom();
    let dx = 0;
    if (r.right > window.innerWidth - pad) dx = (window.innerWidth - pad) - r.right;
    else if (r.left < pad) dx = pad - r.left;
    if (dx) el.style.transform = `translateX(calc(-50% + ${Math.round(dx / z)}px))`;
    if (r.bottom > window.innerHeight - pad) el.style.top = `${tip.y - r.height / z - 16}px`;
  }, [tip]);

  return (
    <header className="toolbar" data-testid="toolbar" onMouseOver={showTip} onMouseOut={hideTip}>
      {tip && createPortal(
        <div
          ref={tipRef}
          className="toolbar-tooltip"
          style={{ position: 'fixed', left: tip.x, top: tip.y, transform: 'translateX(-50%)' }}
        >
          {tip.text}
        </div>,
        document.body,
      )}
      <input
        ref={fileInputRef}
        type="file"
        /* NO `accept` in the browser — deliberate, and load-bearing on iPad.
         *
         * Safari resolves each `accept` extension token to a UTI. `.pdf` maps
         * to com.adobe.pdf; every board extension we support (`.pcb`, `.bvr`,
         * `.fz`, `.brd`, `.tvw`, `.kicad_pcb`, …) is unregistered on iOS, so it
         * resolves to a dynamic UTI that matches nothing. The Files picker then
         * greys out every board file and offers PDFs only — which on a tablet,
         * where there is no drag-and-drop, means the app cannot open a board at
         * all. Android pickers degrade the same way for extensions with no MIME
         * mapping.
         *
         * Filtering buys nothing here anyway: `detectFormat` sniffs header
         * bytes and only falls back to the extension, and drag-and-drop has
         * never filtered. Electron keeps the list — a native dialog resolves
         * these extensions correctly and gives the user a real "All Files"
         * escape, so there the filter is help rather than a wall. */
        {...(isElectron() ? { accept: [...getAllExtensions(), '.pdf'].join(',') } : {})}
        multiple
        onChange={handleFileChange}
        style={{ display: 'none' }}
        data-testid="file-input"
      />
      {/* ── App bar (v0.39): the bar is about the app, the board's own bar is
          about the board. Sidebar cycle and Open on the left, search in the
          centre, window mode / about / version on the right. Side, rotate,
          mirror, butterfly and traces live in the board ribbon now — same
          store actions, same shortcuts, only the button's home moved. ── */}
      <SidebarCycleButton />
      <div className="toolbar-brand" translate="no" aria-label={BRAND_NAME}>
        <img src="./logo.png" alt="" className="toolbar-brand-logo" width={24} height={24} />
        <span className="toolbar-brand-name">{BRAND_SHORT}</span>
        <span className="toolbar-brand-sub">{BRAND_SUBTITLE}</span>
      </div>
      <span className="toolbar-brand-divider" aria-hidden="true" />
      <button
        onClick={handleFileOpen}
        className="toolbar-btn toolbar-quiet"
        data-testid="open-btn"
        data-tooltip={isElectron() ? t('toolbar.open.tooltip', 'Open boards or PDFs') : t('toolbar.open.tooltipDevice', 'Open boards or PDFs from your device')}
      >
        <MaterialSymbol name="folder_open" size={17} />{t('toolbar.open', 'Open')}
      </button>

      {/* ── Search, centred ── */}
      <div className="toolbar-spacer" />
      <GlobalSearch />
      <div className="toolbar-spacer" />

      {/* Pop-out needs a real second window. The offline single file has no
       *  popout.html to open, and a tablet's window.open is a new tab (iPadOS)
       *  or nothing — so the control is hidden where it can only fail. Read
       *  once at render: the pointer type does not change. */}
      {!isOfflineBuild() && !COARSE_POINTER && (
        <button
          onClick={() => toggleTwoWindowMode()}
          className={`toolbar-btn toolbar-quiet ${twoWindow ? 'active' : ''}`}
          data-testid="two-window-toggle"
          data-tooltip={twoWindow
            ? t('toolbar.twoWindow.on', '2-window mode ON — click to re-dock PDF into main window')
            : t('toolbar.twoWindow.off', '2-window mode — detach PDF viewer into its own window')}
        >
          <MaterialSymbol name={twoWindow ? 'view_column_2' : 'splitscreen_left'} size={17} />
          <span>{t('toolbar.twoWindow', '2-Window')}</span>
        </button>
      )}

      {/* "Save as BVR3" was a permanently-disabled placeholder (export path
          still has a side-inversion bug). Dead chrome trains users to ignore
          the toolbar — removed until the feature actually ships, at which
          point it belongs in an overflow menu. exportToBVR3 stays in parsers. */}

      <button
        type="button"
        className="toolbar-btn toolbar-quiet"
        data-testid="toolbar-microscope-btn"
        onClick={ensureMicroscopePanel}
        data-tooltip={t('panel.microscope.title', 'Microscope')}
      >
        <MaterialSymbol name="biotech" size={17} />
        <span>{t('panel.microscope.title', 'Microscope')}</span>
      </button>

      <button
        type="button"
        className="toolbar-btn toolbar-quiet"
        data-testid="toolbar-panic-btn"
        onClick={() => ensurePanicWorkspacePanel()}
        data-tooltip={t('panel.panicWorkspace.title', 'Panic Full & Faulty Notes')}
      >
        <MaterialSymbol name="warning" size={17} />
        <span>{t('toolbar.panicFull', 'Panic Full')}</span>
      </button>

      <CommunityAccountBadge />
      <ThemeBadge />
      <InfoBadge />
      {!isElectron() && !isLiteBuild() && <UpdateBadge update={update} />}
      {isElectron() && <DesktopUpdateBadge />}
      {isLiteBuild() && !isOfflineBuild() && <DownloadOfflineButton />}
    </header>
  );
}
