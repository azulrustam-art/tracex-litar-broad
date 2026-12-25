/**
 * Local repair case & bench measurement log store for TraceX Litar Broad.
 *
 * Stores repair cases, diode/voltage/resistance/current readings, microscope
 * photo snapshots, and diagnostic playbook progress in `localStorage` so
 * technicians keep structured records right inside the browser (works offline
 * and with the Docker backend).
 */
import { useSyncExternalStore } from 'react';

export type RepairStatus = 'diagnosing' | 'waiting_parts' | 'fixed' | 'unrepairable';
export type MeasurementKind = 'diode' | 'voltage' | 'resistance' | 'current';
export type MeasurementVerdict = 'ok' | 'short' | 'open' | 'abnormal' | 'info';
export type PlaybookStepState = 'pass' | 'fault';

export interface RepairMeasurement {
  id: string;
  target: string;
  kind: MeasurementKind;
  value: string;
  expected?: string;
  verdict: MeasurementVerdict;
  note?: string;
  timestamp: number;
}

export interface RepairPhoto {
  id: string;
  dataUrl: string;
  caption: string;
  target?: string;
  timestamp: number;
}

export interface RepairCase {
  id: string;
  title: string;
  jobRef: string;
  deviceModel: string;
  boardName: string;
  symptom: string;
  status: RepairStatus;
  notes: string;
  measurements: RepairMeasurement[];
  photos: RepairPhoto[];
  playbookSteps: Record<string, Record<string, PlaybookStepState>>;
  createdAt: number;
  updatedAt: number;
}

export interface RepairLogSnapshot {
  cases: RepairCase[];
  activeCaseId: string | null;
}

const STORAGE_KEY = 'tracex-repair-cases-v1';
export const MAX_PHOTOS_PER_CASE = 6;
const MAX_PHOTO_DATA_URL_LEN = 1_200_000;

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadInitial(): RepairLogSnapshot {
  if (typeof localStorage === 'undefined') return { cases: [], activeCaseId: null };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { cases: [], activeCaseId: null };
    const parsed = JSON.parse(raw) as Partial<RepairLogSnapshot>;
    const cases = Array.isArray(parsed.cases) ? parsed.cases : [];
    const activeCaseId =
      typeof parsed.activeCaseId === 'string' && cases.some(c => c.id === parsed.activeCaseId)
        ? parsed.activeCaseId
        : cases[0]?.id ?? null;
    return { cases, activeCaseId };
  } catch {
    return { cases: [], activeCaseId: null };
  }
}

function persist(snap: RepairLogSnapshot): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    return true;
  } catch {
    return false;
  }
}

const STATUS_TEXT: Record<RepairStatus, string> = {
  diagnosing: 'Diagnosing',
  waiting_parts: 'Waiting Parts',
  fixed: 'Fixed',
  unrepairable: 'Unrepairable',
};

/** Build a portable Markdown repair report for a case. */
export function formatCaseMarkdown(c: RepairCase): string {
  const lines: string[] = [];
  lines.push(`# ${c.title || 'Repair Case'}`);
  lines.push('');
  const meta: string[] = [];
  if (c.jobRef) meta.push(`- **Job Ref:** ${c.jobRef}`);
  if (c.deviceModel) meta.push(`- **Device Model:** ${c.deviceModel}`);
  if (c.boardName) meta.push(`- **Board:** ${c.boardName}`);
  meta.push(`- **Status:** ${STATUS_TEXT[c.status] ?? c.status}`);
  meta.push(`- **Updated:** ${new Date(c.updatedAt).toISOString()}`);
  lines.push(...meta);

  if (c.symptom.trim()) {
    lines.push('', '## Symptom', '', c.symptom.trim());
  }

  lines.push('', '## Measurements', '');
  if (c.measurements.length === 0) {
    lines.push('_No measurements recorded._');
  } else {
    lines.push('| Target | Type | Reading | Expected | Verdict | Note |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const m of c.measurements) {
      const esc = (s?: string) => (s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      lines.push(
        `| ${esc(m.target)} | ${esc(m.kind)} | ${esc(m.value)} | ${esc(m.expected)} | ${esc(m.verdict)} | ${esc(m.note)} |`,
      );
    }
  }

  const pbEntries = Object.entries(c.playbookSteps ?? {});
  const pbLines: string[] = [];
  for (const [pbId, steps] of pbEntries) {
    const marked = Object.entries(steps);
    if (marked.length === 0) continue;
    pbLines.push(`- **${pbId}**: ${marked.map(([sid, st]) => `${sid}=${st}`).join(', ')}`);
  }
  if (pbLines.length > 0) {
    lines.push('', '## Diagnostic Playbook Steps', '', ...pbLines);
  }

  if (c.notes.trim()) {
    lines.push('', '## Bench Notes', '', c.notes.trim());
  }

  lines.push('', `## Photos`, '', `${c.photos.length} attached photo(s).`);
  lines.push('');
  return lines.join('\n');
}

class RepairLogStore {
  private snap: RepairLogSnapshot = loadInitial();
  private listeners = new Set<() => void>();

  private emit(next: RepairLogSnapshot, shouldPersist = true): boolean {
    if (shouldPersist && !persist(next)) return false;
    this.snap = next;
    this.listeners.forEach(fn => fn());
    return true;
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };

  getSnapshot = (): RepairLogSnapshot => this.snap;

  list(): RepairCase[] {
    return this.snap.cases;
  }

  activeCase(): RepairCase | null {
    if (!this.snap.activeCaseId) return null;
    return this.snap.cases.find(c => c.id === this.snap.activeCaseId) ?? null;
  }

  setActiveCase(id: string | null): void {
    if (id !== null && !this.snap.cases.some(c => c.id === id)) return;
    if (this.snap.activeCaseId === id) return;
    this.emit({ ...this.snap, activeCaseId: id });
  }

  createCase(
    init?: Partial<Pick<RepairCase, 'title' | 'deviceModel' | 'boardName' | 'symptom' | 'jobRef' | 'notes' | 'status'>>,
  ): RepairCase {
    const now = Date.now();
    const board = init?.boardName?.trim() ?? '';
    const title = init?.title?.trim() || (board ? `Case — ${board}` : `Repair Case #${this.snap.cases.length + 1}`);
    const item: RepairCase = {
      id: genId('case'),
      title,
      jobRef: init?.jobRef?.trim() ?? '',
      deviceModel: init?.deviceModel?.trim() ?? '',
      boardName: board,
      symptom: init?.symptom?.trim() ?? '',
      status: init?.status ?? 'diagnosing',
      notes: init?.notes?.trim() ?? '',
      measurements: [],
      photos: [],
      playbookSteps: {},
      createdAt: now,
      updatedAt: now,
    };
    this.emit({
      cases: [item, ...this.snap.cases],
      activeCaseId: item.id,
    });
    return item;
  }

  ensureActiveCase(defaultBoardName?: string): RepairCase {
    const existing = this.activeCase();
    if (existing) return existing;
    if (this.snap.cases.length > 0) {
      this.setActiveCase(this.snap.cases[0].id);
      return this.snap.cases[0];
    }
    return this.createCase({ boardName: defaultBoardName ?? '' });
  }

  updateCase(
    id: string,
    patch: Partial<Pick<RepairCase, 'title' | 'jobRef' | 'deviceModel' | 'boardName' | 'symptom' | 'status' | 'notes'>>,
  ): void {
    const idx = this.snap.cases.findIndex(c => c.id === id);
    if (idx < 0) return;
    const prev = this.snap.cases[idx];
    const updated: RepairCase = { ...prev, ...patch, updatedAt: Date.now() };
    const cases = this.snap.cases.slice();
    cases[idx] = updated;
    this.emit({ ...this.snap, cases });
  }

  deleteCase(id: string): void {
    const cases = this.snap.cases.filter(c => c.id !== id);
    if (cases.length === this.snap.cases.length) return;
    const activeCaseId = this.snap.activeCaseId === id ? (cases[0]?.id ?? null) : this.snap.activeCaseId;
    this.emit({ cases, activeCaseId });
  }

  addMeasurement(caseId: string, m: Omit<RepairMeasurement, 'id' | 'timestamp'>): RepairMeasurement | null {
    const idx = this.snap.cases.findIndex(c => c.id === caseId);
    if (idx < 0) return null;
    const target = m.target.trim();
    const value = m.value.trim();
    if (!target || !value) return null;
    const entry: RepairMeasurement = {
      id: genId('meas'),
      target,
      kind: m.kind,
      value,
      expected: m.expected?.trim() || undefined,
      verdict: m.verdict,
      note: m.note?.trim() || undefined,
      timestamp: Date.now(),
    };
    const prev = this.snap.cases[idx];
    const cases = this.snap.cases.slice();
    cases[idx] = { ...prev, measurements: [entry, ...prev.measurements], updatedAt: Date.now() };
    this.emit({ ...this.snap, cases });
    return entry;
  }

  removeMeasurement(caseId: string, measurementId: string): void {
    const idx = this.snap.cases.findIndex(c => c.id === caseId);
    if (idx < 0) return;
    const prev = this.snap.cases[idx];
    const measurements = prev.measurements.filter(m => m.id !== measurementId);
    if (measurements.length === prev.measurements.length) return;
    const cases = this.snap.cases.slice();
    cases[idx] = { ...prev, measurements, updatedAt: Date.now() };
    this.emit({ ...this.snap, cases });
  }

  addPhoto(caseId: string, photo: Omit<RepairPhoto, 'id' | 'timestamp'>): boolean {
    const idx = this.snap.cases.findIndex(c => c.id === caseId);
    if (idx < 0) return false;
    const prev = this.snap.cases[idx];
    if (prev.photos.length >= MAX_PHOTOS_PER_CASE) return false;
    if (!photo.dataUrl || !photo.dataUrl.startsWith('data:image/')) return false;
    if (photo.dataUrl.length > MAX_PHOTO_DATA_URL_LEN) return false;
    const entry: RepairPhoto = {
      id: genId('img'),
      dataUrl: photo.dataUrl,
      caption: photo.caption.trim() || 'Bench snapshot',
      target: photo.target?.trim() || undefined,
      timestamp: Date.now(),
    };
    const cases = this.snap.cases.slice();
    cases[idx] = { ...prev, photos: [entry, ...prev.photos], updatedAt: Date.now() };
    return this.emit({ ...this.snap, cases });
  }

  removePhoto(caseId: string, photoId: string): void {
    const idx = this.snap.cases.findIndex(c => c.id === caseId);
    if (idx < 0) return;
    const prev = this.snap.cases[idx];
    const photos = prev.photos.filter(p => p.id !== photoId);
    if (photos.length === prev.photos.length) return;
    const cases = this.snap.cases.slice();
    cases[idx] = { ...prev, photos, updatedAt: Date.now() };
    this.emit({ ...this.snap, cases });
  }

  setPlaybookStep(caseId: string, playbookId: string, stepId: string, state: PlaybookStepState | null): void {
    const idx = this.snap.cases.findIndex(c => c.id === caseId);
    if (idx < 0) return;
    const prev = this.snap.cases[idx];
    const nextBook = { ...(prev.playbookSteps[playbookId] ?? {}) };
    if (state === null) delete nextBook[stepId];
    else nextBook[stepId] = state;
    const playbookSteps = { ...prev.playbookSteps, [playbookId]: nextBook };
    const cases = this.snap.cases.slice();
    cases[idx] = { ...prev, playbookSteps, updatedAt: Date.now() };
    this.emit({ ...this.snap, cases });
  }

  /** Reset in-memory state (used by unit tests). */
  resetForTests(): void {
    this.snap = { cases: [], activeCaseId: null };
    persist(this.snap);
    this.listeners.forEach(fn => fn());
  }
}

export const repairLogStore = new RepairLogStore();

export function useRepairLog(): RepairLogSnapshot {
  return useSyncExternalStore(repairLogStore.subscribe, repairLogStore.getSnapshot);
}
