import { describe, it, expect } from 'vitest';
import {
  boardRefIndex,
  resolveRef,
  isLikelyRefdes,
  findClosestParts,
  auditBoardRefs,
} from './BoardRefLinks';
import type { BoardData } from '../parsers';

const board = {
  parts: [{ name: 'U2' }, { name: 'U7800' }, { name: 'U7801' }, { name: 'PQ1900' }, { name: 'C1' }, { name: 'R100' }],
  nets: new Map([['PP3V3_S5', {}], ['GND', {}], ['reset', {}], ['MEM_A<7>', {}]]),
} as unknown as BoardData;

describe('resolveRef', () => {
  const ix = boardRefIndex(board);
  it('finds parts and nets by exact name', () => {
    expect(resolveRef('U2', ix)).toEqual({ kind: 'part', name: 'U2' });
    expect(resolveRef('PP3V3_S5', ix)).toEqual({ kind: 'net', name: 'PP3V3_S5' });
    expect(resolveRef('MEM_A<7>', ix)).toEqual({ kind: 'net', name: 'MEM_A<7>' });
  });
  it('takes a refdes in another case, but only with a digit', () => {
    expect(resolveRef('pq1900', ix)).toEqual({ kind: 'part', name: 'PQ1900' });
  });
  it('does not link ordinary words', () => {
    expect(resolveRef('reset', ix)).toBeNull();      // a net, but lower-case prose
    expect(resolveRef('the', ix)).toBeNull();
    expect(resolveRef('U3', ix)).toBeNull();         // not on this board
  });
});

describe('isLikelyRefdes', () => {
  it('matches standard PCB reference designators', () => {
    expect(isLikelyRefdes('U999')).toBe(true);
    expect(isLikelyRefdes('PQ1900')).toBe(true);
    expect(isLikelyRefdes('C401A')).toBe(true);
    expect(isLikelyRefdes('FL2010')).toBe(true);
    expect(isLikelyRefdes('R12')).toBe(true);
  });
  it('excludes buses, power states, voltage rails, and underscored names', () => {
    expect(isLikelyRefdes('I2C')).toBe(false);
    expect(isLikelyRefdes('I2S')).toBe(false);
    expect(isLikelyRefdes('SPI')).toBe(false);
    expect(isLikelyRefdes('USB2')).toBe(false);
    expect(isLikelyRefdes('USB3')).toBe(false);
    expect(isLikelyRefdes('PD3')).toBe(false);
    expect(isLikelyRefdes('S5')).toBe(false);
    expect(isLikelyRefdes('S0')).toBe(false);
    expect(isLikelyRefdes('M1')).toBe(false);
    expect(isLikelyRefdes('A15')).toBe(false);
    expect(isLikelyRefdes('H2')).toBe(false);
    expect(isLikelyRefdes('V3')).toBe(false);
    expect(isLikelyRefdes('LDO3')).toBe(false);
    expect(isLikelyRefdes('3V3')).toBe(false);
    expect(isLikelyRefdes('1V8')).toBe(false);
    expect(isLikelyRefdes('PP3V3_S5')).toBe(false);
  });
});

describe('findClosestParts', () => {
  const ix = boardRefIndex(board);
  it('suggests closest real parts on the board', () => {
    expect(findClosestParts('U7809', ix)).toEqual(['U7801', 'U7800', 'U2']);
    expect(findClosestParts('U7809', ix, 2)).toEqual(['U7801', 'U7800']);
  });
});

describe('auditBoardRefs', () => {
  it('separates verified and unverified refs and skips code fences', () => {
    const text = 'Check U7800 on PP3V3_S5 and ignore U999? Also USB3 and I2C.\n```\nU8888 C9999\n```';
    expect(auditBoardRefs(text, board)).toEqual({
      verified: ['U7800', 'PP3V3_S5'],
      unverified: ['U999'],
    });
  });
});
