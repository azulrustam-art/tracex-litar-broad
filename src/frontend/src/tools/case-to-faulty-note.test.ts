import { describe, it, expect } from 'vitest';
import { convertRepairCaseToFaultyNote } from './case-to-faulty-note';
import type { RepairCase } from '../store/repair-log-store';
import partIndexDoc from '../data/part-index.json';

describe('convertRepairCaseToFaultyNote', () => {
  it('promotes a repair case into a LOCAL Faulty Note with enriched part-index coordinates', () => {
    const sampleCase: RepairCase = {
      id: 'case-abc123',
      title: 'USB-C stuck 5V on 820-02020',
      jobRef: 'TX-202',
      deviceModel: 'MacBook Pro M1',
      boardName: '820-02020-A.brd',
      symptom: 'No 20V negotiation, CD3217 I2C0 fault',
      status: 'fixed',
      notes: 'Replaced shorted U3100 and checked PP3V3_G3H.',
      measurements: [
        { id: 'm1', target: 'U3100', kind: 'diode', value: '0.012 V', verdict: 'short', timestamp: 1 },
        { id: 'm2', target: 'PP3V3_G3H', kind: 'voltage', value: '3.30 V', verdict: 'ok', timestamp: 2 },
      ],
      photos: [],
      playbookSteps: {},
      createdAt: 1,
      updatedAt: 2,
    };

    const note = convertRepairCaseToFaultyNote(sampleCase, partIndexDoc);
    expect(note.source).toBe('LOCAL');
    expect(note.boardModels).toEqual(['820-02020']);
    expect(note.refDes).toContain('U3100');
    expect(note.refDes).not.toContain('PP3V3_G3H');
    expect(note.panicKeywords).toContain('CD3217');
    expect(note.suspectedComponents?.[0]?.componentId).toBe('820-02020:U3100');
    expect(note.suspectedComponents?.[0]?.x).toBe(165);
    expect(note.severity).toBe('high');
  });
});
