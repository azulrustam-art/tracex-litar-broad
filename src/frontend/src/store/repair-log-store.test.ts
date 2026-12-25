import { describe, it, expect, beforeEach } from 'vitest';
import { repairLogStore, formatCaseMarkdown, MAX_PHOTOS_PER_CASE } from './repair-log-store';

describe('repairLogStore', () => {
  beforeEach(() => {
    repairLogStore.resetForTests();
  });

  it('creates, updates, selects, and deletes repair cases', () => {
    const c1 = repairLogStore.createCase({
      title: 'iPhone 13 Pro — No Power',
      deviceModel: 'iPhone 13 Pro',
      boardName: '820-02016.brd',
      symptom: 'Draws 0.00 A on bench supply',
    });
    expect(repairLogStore.activeCase()?.id).toBe(c1.id);

    repairLogStore.updateCase(c1.id, { status: 'waiting_parts', notes: 'Need replacement IC' });
    expect(repairLogStore.activeCase()?.status).toBe('waiting_parts');
    expect(repairLogStore.activeCase()?.notes).toBe('Need replacement IC');

    const c2 = repairLogStore.ensureActiveCase('fallback.brd');
    expect(c2.id).toBe(c1.id);

    repairLogStore.deleteCase(c1.id);
    expect(repairLogStore.list()).toHaveLength(0);
    expect(repairLogStore.activeCase()).toBeNull();
  });

  it('adds and removes measurements cleanly', () => {
    const c = repairLogStore.createCase({ title: 'MacBook M1' });
    expect(repairLogStore.addMeasurement(c.id, { target: '', kind: 'diode', value: '0.410', verdict: 'ok' })).toBeNull();

    const m = repairLogStore.addMeasurement(c.id, {
      target: 'PPBUS_G3H',
      kind: 'voltage',
      value: '12.56 V',
      expected: '12.6 V',
      verdict: 'ok',
      note: 'Stable rail',
    });
    expect(m).not.toBeNull();
    expect(repairLogStore.activeCase()?.measurements).toHaveLength(1);

    repairLogStore.removeMeasurement(c.id, m!.id);
    expect(repairLogStore.activeCase()?.measurements).toHaveLength(0);
  });

  it('enforces max photos per case and validates dataUrl format', () => {
    const c = repairLogStore.createCase({ title: 'Photo Cap Case' });
    expect(repairLogStore.addPhoto(c.id, { dataUrl: 'https://example.com/a.png', caption: 'Bad' })).toBe(false);

    for (let i = 0; i < MAX_PHOTOS_PER_CASE; i++) {
      expect(repairLogStore.addPhoto(c.id, { dataUrl: 'data:image/jpeg;base64,/9j/', caption: `Shot ${i}` })).toBe(true);
    }
    expect(repairLogStore.addPhoto(c.id, { dataUrl: 'data:image/jpeg;base64,/9j/', caption: 'Overflow' })).toBe(false);
    expect(repairLogStore.activeCase()?.photos).toHaveLength(MAX_PHOTOS_PER_CASE);

    const firstId = repairLogStore.activeCase()!.photos[0].id;
    repairLogStore.removePhoto(c.id, firstId);
    expect(repairLogStore.activeCase()?.photos).toHaveLength(MAX_PHOTOS_PER_CASE - 1);
  });

  it('tracks playbook steps and formats markdown report', () => {
    const c = repairLogStore.createCase({
      title: 'Pixel 7 — Short',
      deviceModel: 'Pixel 7',
      boardName: 'board.pcb',
      symptom: 'Warm near PMIC',
    });
    repairLogStore.addMeasurement(c.id, {
      target: 'VBAT',
      kind: 'diode',
      value: '0.002 V',
      expected: '0.32–0.48 V',
      verdict: 'short',
      note: 'Dead short|confirmed',
    });
    repairLogStore.setPlaybookStep(c.id, 'no-power-short', 'main-rail-diode', 'fault');

    const md = formatCaseMarkdown(repairLogStore.activeCase()!);
    expect(md).toContain('# Pixel 7 — Short');
    expect(md).toContain('| VBAT | diode | 0.002 V | 0.32–0.48 V | short | Dead short\\|confirmed |');
    expect(md).toContain('no-power-short');
    expect(md).toContain('main-rail-diode=fault');
  });
});
