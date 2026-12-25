import { describe, it, expect } from 'vitest';
import { DIAGNOSTIC_PLAYBOOKS, findMatchingNets } from './playbooks';
import type { BoardData } from '../parsers';

describe('DIAGNOSTIC_PLAYBOOKS', () => {
  it('defines 4 structured playbooks with unique IDs and non-empty steps', () => {
    expect(DIAGNOSTIC_PLAYBOOKS).toHaveLength(4);
    const ids = new Set(DIAGNOSTIC_PLAYBOOKS.map(p => p.id));
    expect(ids.size).toBe(4);
    for (const pb of DIAGNOSTIC_PLAYBOOKS) {
      expect(pb.steps.length).toBeGreaterThanOrEqual(4);
      const stepIds = new Set(pb.steps.map(s => s.id));
      expect(stepIds.size).toBe(pb.steps.length);
      for (const s of pb.steps) {
        expect(s.title.en.length).toBeGreaterThan(0);
        expect(s.instruction.en.length).toBeGreaterThan(0);
        expect(s.typicalRange.length).toBeGreaterThan(0);
        expect(s.railKeywords.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('findMatchingNets', () => {
  const board = {
    nets: new Map([
      ['GND', {}],
      ['PPBUS_G3H', {}],
      ['PPBUS_G3H_CPU_EXTRA_LONG', {}],
      ['PP3V3_S5', {}],
      ['I2C_PMIC_SCL', {}],
      ['I2C_PMIC_SDA', {}],
      ['VBUS_USBC', {}],
      ['RANDOM_SIGNAL', {}],
    ]),
  } as unknown as BoardData;

  it('returns empty array when no board is open', () => {
    expect(findMatchingNets(null, ['PPBUS'])).toEqual([]);
  });

  it('matches relevant nets sorted by shortest name first and excludes GND', () => {
    const out = findMatchingNets(board, ['PPBUS', 'VBUS', 'GND'], 5);
    expect(out).toEqual(['PPBUS_G3H', 'VBUS_USBC', 'PPBUS_G3H_CPU_EXTRA_LONG']);
  });

  it('respects the limit parameter', () => {
    const out = findMatchingNets(board, ['PPBUS', 'I2C', 'VBUS', 'PP3V3'], 2);
    expect(out).toHaveLength(2);
  });
});
