import { describe, it, expect, beforeEach } from 'vitest';
import { parseIpsLog, analyzePanicFile } from './parseIpsLog.js';
import { matchFaultyNotes, hasWordBoundaryMatch } from './panicMatcher.js';
import {
  resetMemoryDbForTests,
  preparePartRecord,
  syncPartIndexToIdb,
  syncFaultyNotesToIdb,
  upsertFaultyNote,
  deleteFaultyNote,
  getAllFaultyNotes,
  searchPartsInIdb,
} from '../db/tracexIdb.js';
import faultyNotesDoc from '../data/faulty-notes.json';
import partIndexDoc from '../data/part-index.json';

describe('parseIpsLog & analyzePanicFile', () => {
  it('parses NDJSON .ips header, boardModel, ThermalMonit, and word-boundary keywords', () => {
    const raw = [
      '{"bug_type":"210","timestamp":"2026-12-25 04:00:00 +0800","os_version":"iOS 18.1","hardwareModel":"820-02020"}',
      JSON.stringify({
        product: 'MacBookPro17,1',
        panicString: 'ThermalMonitord timeout\nMissing sensor(s): mic1 Prs0 TG0B\nsoap word should not trigger',
      }),
    ].join('\n');
    const report = parseIpsLog(raw);
    expect(report.format).toBe('ips-ndjson');
    expect(report.boardModel).toBe('820-02020');
    expect(report.keywords).toContain('ThermalMonit');
    expect(report.keywords).not.toContain('AOP');
    expect(report.missingSensors).toEqual(['mic1', 'Prs0', 'TG0B']);
  });

  it('extracts panicString fallback on malformed JSON', async () => {
    const res = await analyzePanicFile({
      name: 'truncated.ips',
      content: '{"board_id":"820-02443","panicString":"AOP PANIC at J4500',
    });
    expect(res.fileName).toBe('truncated.ips');
    expect(res.boardModel).toBe('820-02443');
    expect(res.keywords).toContain('AOP PANIC');
    expect(res.refDesMentions).toContain('J4500');
  });
});

describe('matchFaultyNotes', () => {
  it('enforces word boundaries so U3100 never matches U3100A', () => {
    expect(hasWordBoundaryMatch('U3100 fault', 'U3100')).toBe(true);
    expect(hasWordBoundaryMatch('U3100A fault', 'U3100')).toBe(false);
    const report = parseIpsLog('Board: 820-02020\nU3100A port B fault');
    const ids = matchFaultyNotes(report, faultyNotesDoc, partIndexDoc).map(m => m.note.id);
    expect(ids).toContain('fn-seed-usbc-u3100a');
    expect(ids).not.toContain('fn-seed-usbc-u3100');
  });

  it('matches ThermalMonit, returns [] for no match, and supports fallback keywords', () => {
    const thermal = matchFaultyNotes(
      parseIpsLog('820-02020 ThermalMonit Missing sensor(s): mic1'),
      faultyNotesDoc,
      partIndexDoc,
    );
    expect(thermal[0]?.note.id).toBe('fn-seed-thermal-01');
    expect(thermal[0]?.resolvedComponents.every(c => c.resolved)).toBe(true);

    const none = matchFaultyNotes(
      parseIpsLog('820-02020 normal boot log'),
      faultyNotesDoc,
      partIndexDoc,
    );
    expect(none).toEqual([]);

    const fallback = matchFaultyNotes(
      { panicString: '', boardModel: '820-02020', keywords: ['ThermalMonit', 'Prs0'], refDesMentions: [] },
      faultyNotesDoc,
      partIndexDoc,
    );
    expect(fallback[0]?.note.id).toBe('fn-seed-thermal-01');
    expect(fallback[0]?.matchedViaFallback).toBe(true);
  });
});

describe('tracexIdb', () => {
  beforeEach(() => resetMemoryDbForTests());

  it('precomputes search fields, preserves LOCAL notes on sync, and protects SEED deletes', async () => {
    const u3100Raw = partIndexDoc.parts.find(p => p.refDes === 'U3100');
    expect(u3100Raw).toBeDefined();
    const u3100 = preparePartRecord(u3100Raw!);
    expect(u3100.refDesLower).toBe('u3100');
    expect(u3100.searchBlob).toContain('pp3v3_g3h');

    await syncPartIndexToIdb(partIndexDoc);
    const hits = await searchPartsInIdb('u3100', { boardModel: '820-02020' });
    expect(hits.some(p => p.refDes === 'U3100')).toBe(true);

    await syncFaultyNotesToIdb(faultyNotesDoc);
    await upsertFaultyNote({
      id: 'fn-local-vitest',
      title: 'Local Bench Note',
      category: 'power',
      boardModels: ['820-02020'],
      panicKeywords: ['BENCH_TEST'],
      refDes: ['C7050'],
      symptom: 'test',
    });

    await syncFaultyNotesToIdb({
      ...faultyNotesDoc,
      version: '1.1.0',
      notes: faultyNotesDoc.notes.map(n =>
        n.id === 'fn-local-sample-01' ? { ...n, title: 'SHOULD NOT OVERWRITE', source: 'SEED' } : n,
      ),
    });

    const notes = await getAllFaultyNotes();
    expect(notes.some(n => n.id === 'fn-local-vitest' && n.source === 'LOCAL')).toBe(true);
    expect(notes.find(n => n.id === 'fn-local-sample-01')?.title).not.toBe('SHOULD NOT OVERWRITE');

    await expect(deleteFaultyNote('fn-seed-thermal-01')).rejects.toThrow(/protected/i);
    expect((await deleteFaultyNote('fn-seed-thermal-01', { allowSeedDelete: true })).deleted).toBe(true);
    expect((await deleteFaultyNote('fn-local-vitest')).deleted).toBe(true);
  });
});
