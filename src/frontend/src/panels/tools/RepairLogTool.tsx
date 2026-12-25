/**
 * Repair Case & Bench Measurement Log tool inside the Tools sidebar.
 *
 * All data lives locally in `localStorage` via `repairLogStore` (works offline
 * and alongside the Docker server). Supports multiple cases, metadata, diode /
 * voltage / resistance / current readings with clickable board targets,
 * attached microscope/bench photos, and portable Markdown / JSON export.
 */
import { useRef, useState } from 'react';
import {
  IconBookmarkPlus,
  IconCamera,
  IconDownload,
  IconMessageChatbot,
  IconPhotoUp,
  IconPlus,
  IconTargetArrow,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useT } from '../../i18n/react';
import { boardStore } from '../../store/board-store';
import { useBoardStore } from '../../hooks/useBoardStore';
import { ensureMicroscopePanel } from '../../store/dockview-api';
import { boardRefIndex, resolveRef } from '../../components/BoardRefLinks';
import { attachImageToAssistant } from '../../store/assistant-store';
import { convertRepairCaseToFaultyNote } from '../../tools/case-to-faulty-note';
import { upsertFaultyNote, getAllParts } from '../../db/tracexIdb.js';
import {
  MAX_PHOTOS_PER_CASE,
  formatCaseMarkdown,
  repairLogStore,
  useRepairLog,
  type MeasurementKind,
  type MeasurementVerdict,
  type RepairCase,
  type RepairPhoto,
  type RepairStatus,
} from '../../store/repair-log-store';

const STATUS_OPTIONS: readonly RepairStatus[] = ['diagnosing', 'waiting_parts', 'fixed', 'unrepairable'];
const KIND_OPTIONS: readonly MeasurementKind[] = ['diode', 'voltage', 'resistance', 'current'];
const VERDICT_OPTIONS: readonly MeasurementVerdict[] = ['ok', 'short', 'open', 'abnormal', 'info'];

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugify(text: string): string {
  return (text || 'repair-case')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'repair-case';
}

function compressImageToDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      if (typeof reader.result !== 'string') { resolve(null); return; }
      const img = new Image();
      img.onerror = () => resolve(reader.result as string);
      img.onload = () => {
        const maxEdge = 960;
        const scale = Math.max(img.width, img.height) > maxEdge ? maxEdge / Math.max(img.width, img.height) : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(reader.result as string); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function RepairLogTool() {
  const t = useT();
  useBoardStore();
  const snap = useRepairLog();
  const activeCase: RepairCase | null = snap.activeCaseId
    ? snap.cases.find(c => c.id === snap.activeCaseId) ?? null
    : null;

  const photoInputRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<MeasurementKind>('diode');
  const [value, setValue] = useState('');
  const [expected, setExpected] = useState('');
  const [verdict, setVerdict] = useState<MeasurementVerdict>('ok');
  const [note, setNote] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState<RepairPhoto | null>(null);

  const activeBoardTab = boardStore.activeTab;
  const activeBoard = activeBoardTab?.board ?? null;

  const statusLabel = (s: RepairStatus): string => {
    switch (s) {
      case 'diagnosing': return t('repairlog.status.diagnosing', 'Diagnosing');
      case 'waiting_parts': return t('repairlog.status.waitingParts', 'Waiting parts');
      case 'fixed': return t('repairlog.status.fixed', 'Fixed');
      case 'unrepairable': return t('repairlog.status.unrepairable', 'Unrepairable');
    }
  };

  const kindLabel = (k: MeasurementKind): string => {
    switch (k) {
      case 'diode': return t('repairlog.kind.diode', 'Diode');
      case 'voltage': return t('repairlog.kind.voltage', 'Voltage');
      case 'resistance': return t('repairlog.kind.resistance', 'Resistance');
      case 'current': return t('repairlog.kind.current', 'Current');
    }
  };

  const verdictLabel = (v: MeasurementVerdict): string => {
    switch (v) {
      case 'ok': return t('repairlog.verdict.ok', 'OK');
      case 'short': return t('repairlog.verdict.short', 'Short');
      case 'open': return t('repairlog.verdict.open', 'Open');
      case 'abnormal': return t('repairlog.verdict.abnormal', 'Abnormal');
      case 'info': return t('repairlog.verdict.info', 'Info');
    }
  };

  const handleCreateCase = () => {
    repairLogStore.createCase({
      boardName: activeBoardTab?.fileName ?? '',
    });
  };

  const handleDeleteCase = () => {
    if (!activeCase) return;
    repairLogStore.deleteCase(activeCase.id);
    setPreviewPhoto(null);
  };

  const handleExportMd = () => {
    if (!activeCase) return;
    downloadText(`${slugify(activeCase.title)}.md`, formatCaseMarkdown(activeCase), 'text/markdown;charset=utf-8');
  };

  const handleExportJson = () => {
    if (!activeCase) return;
    downloadText(`${slugify(activeCase.title)}.json`, JSON.stringify(activeCase, null, 2), 'application/json;charset=utf-8');
  };

  const handleFillSelection = () => {
    const picked = boardStore.selectedPart?.name || boardStore.selection.highlightedNet || '';
    if (picked) {
      setTarget(picked);
    } else {
      boardStore.addToast(t('repairlog.toast.noSelection', 'Select a part or net on the board first.'), 'info');
    }
  };

  const handleAddMeasurement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase) return;
    const entry = repairLogStore.addMeasurement(activeCase.id, {
      target,
      kind,
      value,
      expected,
      verdict,
      note,
    });
    if (!entry) return;
    setTarget('');
    setValue('');
    setExpected('');
    setNote('');
  };

  const jumpToTarget = (name: string) => {
    if (!activeBoard) return;
    const ref = resolveRef(name, boardRefIndex(activeBoard));
    const nav = { cause: 'lookup' as const, from: 'RepairLog' };
    if (ref?.kind === 'part') boardStore.focusPart(ref.name, nav);
    else if (ref?.kind === 'net') boardStore.focusNet(ref.name, nav);
    else boardStore.focusNet(name, nav);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeCase) return;
    const dataUrl = await compressImageToDataUrl(file);
    if (!dataUrl) {
      boardStore.addToast(t('repairlog.toast.photoFailed', 'Could not attach image (limit of 6 photos or storage full).'), 'error');
      return;
    }
    const ok = repairLogStore.addPhoto(activeCase.id, {
      dataUrl,
      caption: file.name || t('repairlog.photo.defaultCaption', 'Bench photo'),
      target: boardStore.selectedPart?.name || boardStore.selection.highlightedNet || undefined,
    });
    if (!ok) {
      boardStore.addToast(t('repairlog.toast.photoFailed', 'Could not attach image (limit of 6 photos or storage full).'), 'error');
    }
  };

  return (
    <div className="repairlog-tool" data-testid="repairlog-tool">
      <div className="repairlog-top">
        <select
          className="repairlog-select"
          data-testid="repairlog-case-select"
          value={activeCase?.id ?? ''}
          aria-label={t('repairlog.selectCase', 'Active repair case')}
          onChange={e => repairLogStore.setActiveCase(e.target.value || null)}
        >
          {snap.cases.length === 0 ? (
            <option value="">{t('repairlog.noCasesOption', 'No repair cases yet')}</option>
          ) : (
            snap.cases.map(c => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))
          )}
        </select>
        <button
          type="button"
          className="repairlog-btn repairlog-btn-primary"
          data-testid="repairlog-new-case"
          onClick={handleCreateCase}
        >
          <IconPlus size={14} />
          <span>{t('repairlog.newCase', 'New')}</span>
        </button>
      </div>

      {!activeCase ? (
        <div className="repairlog-empty" data-testid="repairlog-empty">
          <p>{t('repairlog.emptyText', 'Keep diode, voltage, resistance, current readings, and microscope snapshots stored locally on this device.')}</p>
          <button
            type="button"
            className="repairlog-btn repairlog-btn-primary"
            onClick={handleCreateCase}
          >
            <IconPlus size={14} />
            <span>{t('repairlog.createFirst', 'Create first repair case')}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="repairlog-actions-row">
            <button
              type="button"
              className="repairlog-btn"
              data-testid="repairlog-export-md"
              onClick={handleExportMd}
            >
              <IconDownload size={13} />
              <span>{t('repairlog.exportMd', 'Export MD')}</span>
            </button>
            <button
              type="button"
              className="repairlog-btn"
              data-testid="repairlog-export-json"
              onClick={handleExportJson}
            >
              <IconDownload size={13} />
              <span>{t('repairlog.exportJson', 'Export JSON')}</span>
            </button>
            <button
              type="button"
              className="repairlog-btn"
              data-testid="repairlog-promote-note"
              title={t('repairlog.promoteTitle', 'Promote this case into a LOCAL Faulty Note for Panic Full matching')}
              onClick={() => {
                void (async () => {
                  try {
                    const parts = await getAllParts();
                    const note = convertRepairCaseToFaultyNote(activeCase, {
                      version: '1.0.0',
                      updatedAt: new Date().toISOString(),
                      boards: [],
                      parts,
                    });
                    const saved = await upsertFaultyNote(note);
                    window.dispatchEvent(new CustomEvent('tracex-db-updated'));
                    boardStore.addToast(
                      t('repairlog.toast.promoted', 'Saved "{title}" to Faulty Notes (LOCAL).', { title: saved.title }),
                      'info',
                    );
                  } catch (err) {
                    boardStore.addToast(
                      err instanceof Error ? err.message : String(err),
                      'error',
                    );
                  }
                })();
              }}
            >
              <IconBookmarkPlus size={13} />
              <span>{t('repairlog.promoteShort', 'Save Note')}</span>
            </button>
            <span className="repairlog-spacer" />
            <button
              type="button"
              className="repairlog-btn repairlog-btn-danger"
              data-testid="repairlog-delete-case"
              title={t('repairlog.deleteCase', 'Delete case')}
              aria-label={t('repairlog.deleteCase', 'Delete case')}
              onClick={handleDeleteCase}
            >
              <IconTrash size={13} />
            </button>
          </div>

          <div className="repairlog-card">
            <label className="repairlog-field">
              <span>{t('repairlog.field.title', 'Case title')}</span>
              <input
                type="text"
                data-testid="repairlog-title-input"
                value={activeCase.title}
                onChange={e => repairLogStore.updateCase(activeCase.id, { title: e.target.value })}
                onKeyDown={e => e.stopPropagation()}
              />
            </label>
            <div className="repairlog-grid-2">
              <label className="repairlog-field">
                <span>{t('repairlog.field.jobRef', 'Job ref')}</span>
                <input
                  type="text"
                  placeholder="TX-1042"
                  value={activeCase.jobRef}
                  onChange={e => repairLogStore.updateCase(activeCase.id, { jobRef: e.target.value })}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
              <label className="repairlog-field">
                <span>{t('repairlog.field.deviceModel', 'Device model')}</span>
                <input
                  type="text"
                  placeholder="iPhone 13 Pro"
                  value={activeCase.deviceModel}
                  onChange={e => repairLogStore.updateCase(activeCase.id, { deviceModel: e.target.value })}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
            </div>
            <div className="repairlog-field">
              <span>{t('repairlog.field.status', 'Status')}</span>
              <div className="repairlog-status-pills" role="group" aria-label={t('repairlog.field.status', 'Status')}>
                {STATUS_OPTIONS.map(s => (
                  <button
                    key={s}
                    type="button"
                    className={`repairlog-pill${activeCase.status === s ? ' is-active' : ''} status-${s}`}
                    onClick={() => repairLogStore.updateCase(activeCase.id, { status: s })}
                  >
                    {statusLabel(s)}
                  </button>
                ))}
              </div>
            </div>
            <label className="repairlog-field">
              <span>{t('repairlog.field.symptom', 'Symptom')}</span>
              <input
                type="text"
                placeholder={t('repairlog.placeholder.symptom', 'e.g. No power, 0.02 A idle draw')}
                value={activeCase.symptom}
                onChange={e => repairLogStore.updateCase(activeCase.id, { symptom: e.target.value })}
                onKeyDown={e => e.stopPropagation()}
              />
            </label>
            <label className="repairlog-field">
              <span>{t('repairlog.field.notes', 'Bench notes')}</span>
              <textarea
                rows={2}
                placeholder={t('repairlog.placeholder.notes', 'Findings, replaced parts, solder work...')}
                value={activeCase.notes}
                onChange={e => repairLogStore.updateCase(activeCase.id, { notes: e.target.value })}
                onKeyDown={e => e.stopPropagation()}
              />
            </label>
          </div>

          <form className="repairlog-card" onSubmit={handleAddMeasurement}>
            <div className="repairlog-section-head">
              <span>{t('repairlog.measurements', 'Measurements')} ({activeCase.measurements.length})</span>
              <button
                type="button"
                className="repairlog-link-btn"
                onClick={handleFillSelection}
              >
                <IconTargetArrow size={13} />
                <span>{t('repairlog.fromSelection', 'From selection')}</span>
              </button>
            </div>
            <div className="repairlog-grid-2">
              <input
                type="text"
                data-testid="repairlog-meas-target"
                placeholder={t('repairlog.placeholder.target', 'Part / Net (e.g. U7800)')}
                value={target}
                onChange={e => setTarget(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
              <select
                value={kind}
                aria-label={t('repairlog.kind.label', 'Measurement type')}
                onChange={e => setKind(e.target.value as MeasurementKind)}
              >
                {KIND_OPTIONS.map(k => (
                  <option key={k} value={k}>{kindLabel(k)}</option>
                ))}
              </select>
            </div>
            <div className="repairlog-grid-2">
              <input
                type="text"
                data-testid="repairlog-meas-value"
                placeholder={t('repairlog.placeholder.value', 'Reading (e.g. 0.420 V)')}
                value={value}
                onChange={e => setValue(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
              <input
                type="text"
                data-testid="repairlog-meas-expected"
                placeholder={t('repairlog.placeholder.expected', 'Expected (optional)')}
                value={expected}
                onChange={e => setExpected(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
            </div>
            <div className="repairlog-grid-add">
              <select
                value={verdict}
                data-testid="repairlog-meas-verdict"
                aria-label={t('repairlog.verdict.label', 'Verdict')}
                onChange={e => setVerdict(e.target.value as MeasurementVerdict)}
              >
                {VERDICT_OPTIONS.map(v => (
                  <option key={v} value={v}>{verdictLabel(v)}</option>
                ))}
              </select>
              <button
                type="submit"
                className="repairlog-btn repairlog-btn-primary"
                data-testid="repairlog-add-meas"
                disabled={!target.trim() || !value.trim()}
              >
                <IconPlus size={14} />
                <span>{t('repairlog.addReading', 'Add')}</span>
              </button>
            </div>

            {activeCase.measurements.length > 0 && (
              <div className="repairlog-meas-list" data-testid="repairlog-meas-list">
                {activeCase.measurements.map(m => {
                  const canJump = !!activeBoard;
                  return (
                    <div key={m.id} className="repairlog-meas-row">
                      <div className="repairlog-meas-main">
                        <button
                          type="button"
                          className={`repairlog-target-btn${canJump ? ' is-clickable' : ''}`}
                          disabled={!canJump}
                          onClick={() => jumpToTarget(m.target)}
                          title={canJump ? t('repairlog.jumpToBoard', 'Show on open board') : m.target}
                          translate="no"
                        >
                          {m.target}
                        </button>
                        <span className="repairlog-meas-kind">{kindLabel(m.kind)}</span>
                        <span className="repairlog-meas-val" translate="no">{m.value}</span>
                        {m.expected && <span className="repairlog-meas-exp" translate="no">({m.expected})</span>}
                        <span className={`repairlog-verdict verdict-${m.verdict}`}>{verdictLabel(m.verdict)}</span>
                      </div>
                      <button
                        type="button"
                        className="repairlog-icon-btn"
                        aria-label={t('repairlog.removeReading', 'Remove measurement')}
                        onClick={() => repairLogStore.removeMeasurement(activeCase.id, m.id)}
                      >
                        <IconX size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </form>

          <div className="repairlog-card">
            <div className="repairlog-section-head">
              <span>{t('repairlog.photos', 'Photos')} ({activeCase.photos.length}/{MAX_PHOTOS_PER_CASE})</span>
              <div className="repairlog-photo-actions">
                <button
                  type="button"
                  className="repairlog-link-btn"
                  onClick={ensureMicroscopePanel}
                >
                  <IconCamera size={13} />
                  <span>{t('repairlog.openMicroscope', 'Microscope')}</span>
                </button>
                <button
                  type="button"
                  className="repairlog-link-btn"
                  disabled={activeCase.photos.length >= MAX_PHOTOS_PER_CASE}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <IconPhotoUp size={13} />
                  <span>{t('repairlog.uploadPhoto', 'Upload')}</span>
                </button>
              </div>
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={e => void handlePhotoUpload(e)}
            />
            {activeCase.photos.length === 0 ? (
              <p className="repairlog-muted">{t('repairlog.noPhotos', 'No snapshots attached yet. Capture from Microscope or upload a photo.')}</p>
            ) : (
              <div className="repairlog-photo-grid">
                {activeCase.photos.map(p => (
                  <div key={p.id} className="repairlog-photo-tile">
                    <button
                      type="button"
                      className="repairlog-photo-thumb-btn"
                      onClick={() => setPreviewPhoto(p)}
                      title={p.caption}
                    >
                      <img src={p.dataUrl} alt={p.caption} className="repairlog-photo-thumb" />
                    </button>
                    <button
                      type="button"
                      className="repairlog-photo-del"
                      aria-label={t('repairlog.removePhoto', 'Remove photo')}
                      onClick={() => {
                        repairLogStore.removePhoto(activeCase.id, p.id);
                        if (previewPhoto?.id === p.id) setPreviewPhoto(null);
                      }}
                    >
                      <IconX size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {previewPhoto && (
              <div className="repairlog-photo-preview">
                <div className="repairlog-section-head">
                  <span translate="no">{previewPhoto.caption}</span>
                  <button
                    type="button"
                    className="repairlog-icon-btn"
                    onClick={() => setPreviewPhoto(null)}
                    aria-label={t('repairlog.closePreview', 'Close preview')}
                  >
                    <IconX size={13} />
                  </button>
                </div>
                <img src={previewPhoto.dataUrl} alt={previewPhoto.caption} className="repairlog-photo-full" />
                <div className="repairlog-photo-actions">
                  <button
                    type="button"
                    className="repairlog-btn repairlog-btn-primary"
                    data-testid="repairlog-photo-send-ai"
                    onClick={() => {
                      const measSummary = activeCase.measurements
                        .slice(-6)
                        .map(m => `${m.target}: ${m.kind}=${m.value} (${m.verdict})`)
                        .join('; ');
                      const parts = [
                        `Inspect this bench photo (${previewPhoto.caption}) for repair case "${activeCase.title}".`,
                        activeCase.symptom ? `Symptom: ${activeCase.symptom}` : '',
                        measSummary ? `Recent measurements: ${measSummary}` : '',
                      ].filter(Boolean);
                      void attachImageToAssistant({
                        dataUrl: previewPhoto.dataUrl,
                        caption: previewPhoto.caption,
                        prompt: parts.join(' '),
                      });
                    }}
                  >
                    <IconMessageChatbot size={13} />
                    <span>{t('repairlog.sendPhotoAi', 'Send to AI')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
