/**
 * Panic Full analyzer + Faulty Notes manager panel for TraceX Litar Broad.
 * Supports `.ips`/`.panic`/`.txt`/`.log` drag-and-drop upload, manual paste,
 * sample ThermalMonit test log, matched FaultyNoteCard list, and creating/
 * deleting shop `LOCAL` notes while protecting built-in `SEED` notes.
 */
import { useMemo, useRef, useState } from 'react';
import { IconUpload, IconSearch, IconPlus, IconTrash, IconSparkles, IconAlertCircle } from '@tabler/icons-react';
import { analyzePanicFile } from '../lib/parseIpsLog.js';
import { matchFaultyNotes } from '../lib/panicMatcher.js';
import { FaultyNoteCard } from './FaultyNoteCard.jsx';

const ACCEPTED_EXT_RE = /\.(ips|panic|txt|log)$/i;

const SAMPLE_THERMAL_LOG = [
  '{"bug_type":"210","timestamp":"2026-12-25 04:00:00.00 +0800","os_version":"iOS 18.1","hardwareModel":"820-02020"}',
  JSON.stringify({
    product: 'MacBookPro17,1',
    build: '24B83',
    panicString:
      'panic(cpu 0 caller 0xfffffe00): userspace watchdog timeout: no successful checkins from ThermalMonitord\n' +
      'Board: 820-02020\n' +
      'Missing sensor(s): mic1 Prs0 TG0B\n' +
      'Check I2C0 sensor hub U5870 and board monitor U5800.\n',
  }),
].join('\n');

export function PanicFullPanel({
  notes = [],
  categories = [],
  boards = [],
  partIndexDoc = null,
  faultyNotesDoc = null,
  onLocateOnBoard,
  onJumpComponent,
  onOpenPartQuery,
  onUpsertNote,
  onDeleteNote,
}) {
  const fileInputRef = useRef(null);
  const [activeTab, setActiveTab] = useState('panic');
  const [rawText, setRawText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [report, setReport] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Faulty Notes library filters + add-LOCAL-note form
  const [noteFilter, setNoteFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState('thermal');
  const [draftBoard, setDraftBoard] = useState(boards[0]?.boardModel ?? '820-02020');
  const [draftKeywords, setDraftKeywords] = useState('');
  const [draftRefDes, setDraftRefDes] = useState('');
  const [draftSymptom, setDraftSymptom] = useState('');
  const [draftGuide, setDraftGuide] = useState('');

  const matches = useMemo(() => {
    if (!report) return [];
    return matchFaultyNotes(report, faultyNotesDoc ?? { notes }, partIndexDoc);
  }, [report, faultyNotesDoc, notes, partIndexDoc]);

  const filteredNotes = useMemo(() => {
    const q = noteFilter.trim().toLowerCase();
    return notes.filter(n => {
      if (categoryFilter && n.category !== categoryFilter) return false;
      if (!q) return true;
      const blob = n.searchBlob || [n.title, n.symptom, ...(n.panicKeywords ?? []), ...(n.refDes ?? [])].join(' ').toLowerCase();
      return blob.includes(q);
    });
  }, [notes, noteFilter, categoryFilter]);

  const runAnalysis = async (source, displayText) => {
    setErrorMessage('');
    setStatusMessage('');
    try {
      const analyzed = await analyzePanicFile(source);
      setReport(analyzed);
      if (typeof displayText === 'string') setRawText(displayText);
      else if (typeof source === 'string') setRawText(source);
      setStatusMessage(`Dianalisis: ${analyzed.fileName} (${analyzed.format})`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFiles = async (fileList) => {
    const file = fileList?.[0];
    if (!file) return;
    if (!ACCEPTED_EXT_RE.test(file.name) && file.type && !file.type.startsWith('text/')) {
      setErrorMessage('Sila pilih fail .ips, .panic, .txt, atau .log.');
      return;
    }
    const text = await file.text().catch(() => '');
    await runAnalysis(file, text);
  };

  const handleSaveLocalNote = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    if (!draftTitle.trim() || typeof onUpsertNote !== 'function') return;
    const kwList = draftKeywords.split(',').map(s => s.trim()).filter(Boolean);
    const refList = draftRefDes.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    const targetBoard = boards.find(b => b.boardModel === draftBoard) ?? boards[0];
    const suspected = refList.map((ref, idx) => ({
      componentId: `${draftBoard}:${ref}`,
      refDes: ref,
      boardId: targetBoard?.boardId ?? `board-${draftBoard}`,
      boardModel: draftBoard,
      role: 'Nota Kedai (LOCAL)',
      layer: 'TOP',
      x: 240 + idx * 80,
      y: 240,
      notes: draftGuide.trim(),
    }));
    try {
      const saved = await onUpsertNote({
        title: draftTitle.trim(),
        category: draftCategory,
        boardModels: [draftBoard],
        panicKeywords: kwList,
        refDes: refList,
        symptom: draftSymptom.trim() || 'Nota pembaikan tempatan kedai.',
        measurementGuide: draftGuide.trim(),
        severity: 'medium',
        source: 'LOCAL',
        suspectedComponents: suspected,
      });
      setStatusMessage(`Nota tempatan disimpan: ${saved.title} (LOCAL)`);
      setDraftTitle('');
      setDraftKeywords('');
      setDraftRefDes('');
      setDraftSymptom('');
      setDraftGuide('');
      setFormOpen(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (note) => {
    setErrorMessage('');
    if (typeof onDeleteNote !== 'function') return;
    try {
      await onDeleteNote(note.id);
      setStatusMessage(`Nota dipadam: ${note.title}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="panic-panel" data-testid="panic-full-panel">
      <div className="panic-header">
        <div className="panic-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'panic'}
            className={`panic-tab${activeTab === 'panic' ? ' is-active' : ''}`}
            data-testid="panic-tab-analyzer"
            onClick={() => setActiveTab('panic')}
          >
            Panic Full
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'notes'}
            className={`panic-tab${activeTab === 'notes' ? ' is-active' : ''}`}
            data-testid="panic-tab-notes"
            onClick={() => setActiveTab('notes')}
          >
            Faulty Notes ({notes.length})
          </button>
        </div>

        <button
          type="button"
          className="faulty-btn faulty-btn-sm"
          data-testid="panic-open-part-query"
          onClick={() => onOpenPartQuery?.('')}
        >
          <IconSearch size={13} />
          <span>Part Query</span>
        </button>
      </div>

      {errorMessage && (
        <div className="panic-banner is-error" data-testid="panic-error-banner">
          <IconAlertCircle size={14} />
          <span>{errorMessage}</span>
        </div>
      )}
      {statusMessage && !errorMessage && (
        <div className="panic-banner is-info" data-testid="panic-status-banner">
          <span>{statusMessage}</span>
        </div>
      )}

      {activeTab === 'panic' && (
        <div className="panic-body">
          <div
            className={`panic-dropzone${dragActive ? ' is-dragover' : ''}`}
            data-testid="panic-dropzone"
            onDragOver={e => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={e => {
              e.preventDefault();
              setDragActive(false);
              void handleFiles(e.dataTransfer?.files);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".ips,.panic,.txt,.log"
              style={{ display: 'none' }}
              data-testid="panic-file-input"
              onChange={e => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <IconUpload size={18} />
            <div className="panic-dropzone-text">
              <strong>Seret fail .ips / .panic / .txt / .log</strong>
              <span>atau tampal teks log secara manual di bawah</span>
            </div>
            <button
              type="button"
              className="faulty-btn faulty-btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              Pilih Fail
            </button>
          </div>

          <textarea
            className="panic-textarea"
            data-testid="panic-textarea"
            rows={5}
            value={rawText}
            placeholder="Tampal kandungan panic log (.ips NDJSON atau panicString biasa)..."
            onChange={e => setRawText(e.target.value)}
            onKeyDown={e => e.stopPropagation()}
          />

          <div className="panic-actions">
            <button
              type="button"
              className="faulty-btn faulty-btn-primary"
              data-testid="panic-analyze-btn"
              disabled={!rawText.trim()}
              onClick={() => void runAnalysis(rawText)}
            >
              <IconSparkles size={14} />
              <span>Analisis Log</span>
            </button>
            <button
              type="button"
              className="faulty-btn"
              data-testid="panic-sample-btn"
              onClick={() => void runAnalysis({ name: 'sample-thermalmonit.ips', content: SAMPLE_THERMAL_LOG }, SAMPLE_THERMAL_LOG)}
            >
              Sampel ThermalMonit
            </button>
            <button
              type="button"
              className="faulty-btn"
              data-testid="panic-clear-btn"
              onClick={() => {
                setRawText('');
                setReport(null);
                setStatusMessage('');
                setErrorMessage('');
              }}
            >
              <IconTrash size={13} />
              <span>Kosongkan</span>
            </button>
          </div>

          {report && (
            <div className="panic-summary-card" data-testid="panic-summary-card">
              <div className="panic-summary-grid">
                <div>
                  <span className="panic-meta-label">Format</span>
                  <strong translate="no">{report.format}</strong>
                </div>
                <div>
                  <span className="panic-meta-label">Board Model</span>
                  <strong translate="no">{report.boardModel || '—'}</strong>
                </div>
                <div>
                  <span className="panic-meta-label">Padanan</span>
                  <strong>{matches.length}</strong>
                </div>
              </div>
              {report.keywords.length > 0 && (
                <div className="panic-token-row">
                  {report.keywords.map(kw => (
                    <span key={kw} className="faulty-chip is-kw" translate="no">{kw}</span>
                  ))}
                  {report.refDesMentions.map(r => (
                    <span key={r} className="faulty-chip is-ref" translate="no">{r}</span>
                  ))}
                </div>
              )}
              {report.panicSummary && (
                <p className="panic-summary-line" translate="no">{report.panicSummary}</p>
              )}
            </div>
          )}

          <div className="panic-results" data-testid="panic-results">
            {report && matches.length === 0 ? (
              <p className="panic-empty">Tiada padanan Faulty Note untuk log ini.</p>
            ) : (
              matches.map(m => (
                <FaultyNoteCard
                  key={m.note.id}
                  note={m.note}
                  matchInfo={m}
                  categories={categories}
                  onLocateOnBoard={onLocateOnBoard}
                  onJumpComponent={onJumpComponent}
                  onOpenPartQuery={onOpenPartQuery}
                  onDeleteNote={handleDelete}
                />
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="panic-body">
          <div className="panic-notes-controls">
            <input
              type="text"
              className="panic-input"
              data-testid="faulty-notes-search"
              placeholder="Tapis nota, kata kunci, refDes..."
              value={noteFilter}
              onChange={e => setNoteFilter(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <select
              className="panic-select"
              value={categoryFilter}
              aria-label="Filter category"
              onChange={e => setCategoryFilter(e.target.value)}
            >
              <option value="">Semua kategori</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <button
              type="button"
              className="faulty-btn faulty-btn-primary"
              data-testid="faulty-add-local-toggle"
              onClick={() => setFormOpen(v => !v)}
            >
              <IconPlus size={14} />
              <span>Nota Kedai (LOCAL)</span>
            </button>
          </div>

          {formOpen && (
            <form className="panic-local-form" data-testid="faulty-local-form" onSubmit={handleSaveLocalNote}>
              <input
                type="text"
                data-testid="local-note-title"
                required
                placeholder="Tajuk nota kedai (cth. Pintas VDD_MAIN U2700)"
                value={draftTitle}
                onChange={e => setDraftTitle(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
              <div className="panic-form-row">
                <select value={draftCategory} onChange={e => setDraftCategory(e.target.value)}>
                  {categories.map(c => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
                <select value={draftBoard} onChange={e => setDraftBoard(e.target.value)}>
                  {boards.map(b => (
                    <option key={b.boardId} value={b.boardModel}>{b.boardModel}</option>
                  ))}
                </select>
              </div>
              <div className="panic-form-row">
                <input
                  type="text"
                  data-testid="local-note-keywords"
                  placeholder="Kata kunci (dipisah koma, cth. ThermalMonit, mic1)"
                  value={draftKeywords}
                  onChange={e => setDraftKeywords(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                />
                <input
                  type="text"
                  data-testid="local-note-refdes"
                  placeholder="refDes (dipisah koma, cth. U5870, Q5810)"
                  value={draftRefDes}
                  onChange={e => setDraftRefDes(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                />
              </div>
              <textarea
                rows={2}
                placeholder="Simptom ringkas..."
                value={draftSymptom}
                onChange={e => setDraftSymptom(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
              <textarea
                rows={2}
                placeholder="Panduan ukuran / pembaikan..."
                value={draftGuide}
                onChange={e => setDraftGuide(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
              <div className="panic-actions">
                <button type="submit" className="faulty-btn faulty-btn-primary" data-testid="local-note-save">
                  Simpan Nota LOCAL
                </button>
                <button type="button" className="faulty-btn" onClick={() => setFormOpen(false)}>
                  Batal
                </button>
              </div>
            </form>
          )}

          <div className="panic-results" data-testid="faulty-notes-list">
            {filteredNotes.map(note => (
              <FaultyNoteCard
                key={note.id}
                note={note}
                categories={categories}
                onLocateOnBoard={onLocateOnBoard}
                onJumpComponent={onJumpComponent}
                onOpenPartQuery={onOpenPartQuery}
                onDeleteNote={handleDelete}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default PanicFullPanel;
