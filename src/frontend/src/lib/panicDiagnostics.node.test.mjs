import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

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
  syncDonorStockToIdb,
  upsertDonorStockItem,
  deleteDonorStockItem,
  getAllDonorStock,
  findDonorMatches,
} from '../db/tracexIdb.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const faultyNotesDoc = JSON.parse(fs.readFileSync(path.join(here, '../data/faulty-notes.json'), 'utf8'));
const partIndexDoc = JSON.parse(fs.readFileSync(path.join(here, '../data/part-index.json'), 'utf8'));
const donorStockDoc = JSON.parse(fs.readFileSync(path.join(here, '../data/donor-stock.json'), 'utf8'));

test('parseIpsLog parses NDJSON .ips header, boardModel, ThermalMonit, missingSensors, and refDes', () => {
  const raw = [
    '{"bug_type":"210","timestamp":"2026-12-25 04:00:00 +0800","os_version":"iOS 18.1","hardwareModel":"820-02020"}',
    JSON.stringify({
      product: 'MacBookPro17,1',
      panicString:
        'panic(cpu 0): userspace watchdog timeout: ThermalMonitord\n' +
        'Missing sensor(s): mic1 Prs0 TG0B\n' +
        'Check U5870 and soap bus dynamic10. Ignore USB3 and I2C0.',
    }),
  ].join('\n');

  const report = parseIpsLog(raw);
  assert.equal(report.format, 'ips-ndjson');
  assert.equal(report.bugType, '210');
  assert.equal(report.boardModel, '820-02020');
  assert.ok(report.keywords.includes('ThermalMonit'));
  assert.ok(report.keywords.includes('mic1'));
  assert.ok(report.keywords.includes('Prs0'));
  assert.ok(report.keywords.includes('TG0B'));
  assert.ok(report.keywords.includes('I2C0'));
  assert.ok(!report.keywords.includes('AOP'), 'word boundary must avoid matching "soap"');
  assert.deepEqual(report.missingSensors, ['mic1', 'Prs0', 'TG0B']);
  assert.ok(report.refDesMentions.includes('U5870'));
  assert.ok(!report.refDesMentions.includes('USB3'));
});

test('parseIpsLog falls back to regex panicString on truncated JSON', () => {
  const broken = '{"bug_type":"210","board_id":"820-02443","panicString":"AOP PANIC at J4500 missing prox\\nline2';
  const report = parseIpsLog(broken);
  assert.equal(report.format, 'json-fallback');
  assert.equal(report.boardModel, '820-02443');
  assert.match(report.panicString, /AOP PANIC at J4500/);
  assert.ok(report.keywords.includes('AOP PANIC'));
  assert.ok(report.refDesMentions.includes('J4500'));
});

test('analyzePanicFile works with plain text and { name, content } objects', async () => {
  const res = await analyzePanicFile({
    name: 'bench.panic',
    content: 'Board 820-02020 ThermalMonit Missing sensor(s): mic1',
  });
  assert.equal(res.fileName, 'bench.panic');
  assert.equal(res.boardModel, '820-02020');
  assert.ok(res.keywords.includes('ThermalMonit'));
});

test('hasWordBoundaryMatch enforces strict boundary so U3100 never matches U3100A', () => {
  assert.equal(hasWordBoundaryMatch('Fault near U3100 controller', 'U3100'), true);
  assert.equal(hasWordBoundaryMatch('Check (U3100).', 'U3100'), true);
  assert.equal(hasWordBoundaryMatch('Fault near U3100A controller', 'U3100'), false);
  assert.equal(hasWordBoundaryMatch('Fault near U31000 controller', 'U3100'), false);
  assert.equal(hasWordBoundaryMatch('Fault near PU3100 controller', 'U3100'), false);
  assert.equal(hasWordBoundaryMatch('Fault near U3100A controller', 'U3100A'), true);
});

test('matchFaultyNotes matches ThermalMonit and enriches suspectedComponents from part-index', () => {
  const report = parseIpsLog('Board: 820-02020\nThermalMonitord timeout\nMissing sensor(s): mic1 Prs0');
  const matches = matchFaultyNotes(report, faultyNotesDoc, partIndexDoc);
  assert.ok(matches.length >= 1);
  const top = matches[0];
  assert.equal(top.note.id, 'fn-seed-thermal-01');
  assert.equal(top.boardModelMatched, true);
  assert.ok(top.matchedKeywords.includes('ThermalMonit'));
  assert.ok(top.resolvedComponents.every(c => c.resolved === true));
  assert.ok(top.resolvedComponents.some(c => c.refDes === 'U5870' && c.boardModel === '820-02020'));
});

test('matchFaultyNotes prevents false positive U3100 match when log only mentions U3100A', () => {
  const report = parseIpsLog('Board: 820-02020\nController U3100A failed negotiation.');
  const matches = matchFaultyNotes(report, faultyNotesDoc, partIndexDoc);
  const ids = matches.map(m => m.note.id);
  assert.ok(ids.includes('fn-seed-usbc-u3100a'));
  assert.ok(!ids.includes('fn-seed-usbc-u3100'), 'U3100 note must not match U3100A');
});

test('matchFaultyNotes returns [] for unrelated log even when boardModel matches', () => {
  const report = parseIpsLog('Board: 820-02020\nAll systems healthy, normal kernel boot completed.');
  const matches = matchFaultyNotes(report, faultyNotesDoc, partIndexDoc);
  assert.deepEqual(matches, []);
});

test('matchFaultyNotes supports fallback keywords when panicString is empty', () => {
  const matches = matchFaultyNotes(
    {
      panicString: '',
      boardModel: '820-02020',
      keywords: ['ThermalMonit', 'mic1'],
      refDesMentions: [],
    },
    faultyNotesDoc,
    partIndexDoc,
  );
  assert.ok(matches.length >= 1);
  assert.equal(matches[0].note.id, 'fn-seed-thermal-01');
  assert.equal(matches[0].matchedViaFallback, true);
  assert.ok(matches[0].matchedKeywords.includes('ThermalMonit'));
});

test('tracexIdb precomputes refDesLower/searchBlob, preserves LOCAL notes on sync, and protects SEED notes on delete', async () => {
  resetMemoryDbForTests();

  const prepared = preparePartRecord(partIndexDoc.parts.find(p => p.refDes === 'U3100'));
  assert.equal(prepared.refDesLower, 'u3100');
  assert.ok(prepared.searchBlob.includes('cd3217b12'));
  assert.ok(prepared.searchBlob.includes('pp3v3_g3h'));

  await syncPartIndexToIdb(partIndexDoc);
  const hits = await searchPartsInIdb('u3100', { boardModel: '820-02020' });
  assert.ok(hits.some(p => p.refDes === 'U3100'));

  await syncFaultyNotesToIdb(faultyNotesDoc);

  // Add a custom shop LOCAL note AND override a SEED id locally to confirm preservation.
  const localNote = await upsertFaultyNote({
    id: 'fn-local-bench-custom',
    title: 'Shop Custom Note',
    category: 'power',
    boardModels: ['820-02020'],
    panicKeywords: ['CUSTOM_PANIC'],
    refDes: ['C7050'],
    symptom: 'Custom local bench symptom',
  });
  assert.equal(localNote.source, 'LOCAL');

  // Re-sync with an updated seed doc that does NOT contain fn-local-bench-custom and tries to change fn-local-sample-01.
  const updatedSeed = {
    version: '2.0.0',
    updatedAt: '2026-12-26T00:00:00Z',
    categories: faultyNotesDoc.categories,
    notes: faultyNotesDoc.notes
      .filter(n => n.id !== 'fn-seed-baseband-rf')
      .map(n => (n.id === 'fn-local-sample-01' ? { ...n, title: 'OVERWRITTEN BY SEED', source: 'SEED' } : n)),
  };
  const syncRes = await syncFaultyNotesToIdb(updatedSeed);
  assert.equal(syncRes.preservedLocal, 1);
  assert.equal(syncRes.deletedSeed, 1);

  const afterNotes = await getAllFaultyNotes();
  assert.ok(afterNotes.some(n => n.id === 'fn-local-bench-custom' && n.source === 'LOCAL'));
  assert.equal(
    afterNotes.find(n => n.id === 'fn-local-sample-01')?.title,
    'Nota Kedai: Pintas PPBUS_G3H Selepas Lonjakan (820-02020)',
  );
  assert.ok(!afterNotes.some(n => n.id === 'fn-seed-baseband-rf'));

  // deleteFaultyNote rejects non-LOCAL unless allowSeedDelete: true.
  await assert.rejects(
    () => deleteFaultyNote('fn-seed-thermal-01'),
    err => err.code === 'SEED_NOTE_PROTECTED',
  );
  const delSeedOk = await deleteFaultyNote('fn-seed-thermal-01', { allowSeedDelete: true });
  assert.equal(delSeedOk.deleted, true);

  const delLocalOk = await deleteFaultyNote('fn-local-bench-custom');
  assert.equal(delLocalOk.deleted, true);
});

test('tracexIdb donor_stock preserves LOCAL items on sync, protects SEED items on delete, and scores compatibility', async () => {
  resetMemoryDbForTests();

  const initial = await syncDonorStockToIdb(donorStockDoc);
  assert.equal(initial.total, donorStockDoc.items.length);

  // Add a custom LOCAL donor item + a package-mismatched part for testing.
  const localItem = await upsertDonorStockItem({
    id: 'ds-local-cd3217-qfn',
    partNumber: 'CD3217B12',
    refDes: 'U3100',
    boardModel: '820-02020',
    category: 'IC',
    package: 'QFN-48',
    condition: 'new',
    qty: 1,
    location: 'Drawer Z',
  });
  assert.equal(localItem.source, 'LOCAL');

  // Re-sync with seed update removing hydra & trying to overwrite ds-local-cd3217-qfn.
  const updatedSeed = {
    version: '2.0.0',
    updatedAt: '2026-12-26T00:00:00Z',
    items: donorStockDoc.items
      .filter(i => i.id !== 'ds-seed-hydra-13')
      .map(i => (i.id === 'ds-seed-cd3217-new' ? i : i))
      .concat([{ ...localItem, source: 'SEED', qty: 99 }]),
  };
  const syncRes = await syncDonorStockToIdb(updatedSeed);
  assert.equal(syncRes.preservedLocal, 1);
  assert.equal(syncRes.deletedSeed, 1);

  const after = await getAllDonorStock();
  assert.equal(after.find(i => i.id === 'ds-local-cd3217-qfn')?.qty, 1);
  assert.equal(after.find(i => i.id === 'ds-local-cd3217-qfn')?.source, 'LOCAL');
  assert.ok(!after.some(i => i.id === 'ds-seed-hydra-13'));

  // SEED deletion is blocked unless allowSeedDelete: true.
  await assert.rejects(
    () => deleteDonorStockItem('ds-seed-cd3217-new'),
    err => err.code === 'SEED_STOCK_PROTECTED',
  );
  const delSeed = await deleteDonorStockItem('ds-seed-cd3217-new', { allowSeedDelete: true });
  assert.equal(delSeed.deleted, true);

  // Check compatibility matching (exact_pn + family_alias + package_mismatch).
  const fullStock = [...donorStockDoc.items, localItem];
  const target = {
    partNumber: 'CD3217B12',
    category: 'IC',
    package: 'BGA-96',
  };
  const matches = findDonorMatches(target, fullStock);
  const exactSafe = matches.find(m => m.item.id === 'ds-seed-cd3217-new');
  const exactMismatch = matches.find(m => m.item.id === 'ds-local-cd3217-qfn');
  const familyAlias = matches.find(m => m.item.id === 'ds-seed-cd3217-donor');
  assert.equal(exactSafe?.matchLevel, 'exact_pn');
  assert.equal(exactSafe?.safetyStatus, 'safe');
  assert.equal(exactMismatch?.matchLevel, 'exact_pn');
  assert.equal(exactMismatch?.safetyStatus, 'package_mismatch');
  assert.equal(familyAlias?.matchLevel, 'family_alias');
  assert.equal(familyAlias?.safetyStatus, 'verify_rating');

  const delLocal = await deleteDonorStockItem('ds-local-cd3217-qfn');
  assert.equal(delLocal.deleted, true);
});

