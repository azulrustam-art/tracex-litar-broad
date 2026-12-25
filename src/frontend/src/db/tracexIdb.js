/**
 * IndexedDB persistence layer (`tracex_db`) for TraceX Litar Broad's Part Query
 * index and Faulty Notes store.
 *
 * Includes a seamless in-memory fallback when `indexedDB` is unavailable (such
 * as Node unit tests or restricted browser contexts) so all sync, precomputed
 * search, `LOCAL`-note preservation, and `SEED`-delete protection semantics work
 * identically everywhere.
 */

export const DB_NAME = 'tracex_db';
export const DB_VERSION = 2;
export const STORE_PARTS = 'parts';
export const STORE_FAULTY_NOTES = 'faulty_notes';
export const STORE_DONOR_STOCK = 'donor_stock';
export const STORE_META = 'meta';

const memoryDb = {
  parts: new Map(),
  faulty_notes: new Map(),
  donor_stock: new Map(),
  meta: new Map(),
};

let dbPromise = null;

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function genLocalNoteId() {
  return `fn-local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function genLocalStockId() {
  return `ds-local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneRecord(rec) {
  if (rec === undefined || rec === null) return rec;
  if (typeof structuredClone === 'function') {
    return structuredClone(rec);
  }
  return JSON.parse(JSON.stringify(rec));
}

/** Reset the Node/fallback in-memory database (used by unit tests). */
export function resetMemoryDbForTests() {
  memoryDb.parts.clear();
  memoryDb.faulty_notes.clear();
  memoryDb.donor_stock.clear();
  memoryDb.meta.clear();
  dbPromise = null;
}

/** Precompute `refDesLower` and `searchBlob` for fast Part Query lookup. */
export function preparePartRecord(part) {
  const refDes = String(part?.refDes ?? '').trim();
  const refDesLower = refDes.toLowerCase();
  const componentId = String(
    part?.componentId || `${part?.boardModel || part?.boardId || 'board'}:${refDes || 'part'}`,
  ).trim();
  const tokens = [
    componentId,
    part?.boardId,
    part?.boardModel,
    refDes,
    part?.partNumber,
    part?.category,
    part?.description,
    part?.package,
    part?.layer,
    ...(Array.isArray(part?.nets) ? part.nets : []),
    ...(Array.isArray(part?.aliases) ? part.aliases : []),
  ]
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
    .map(v => String(v).toLowerCase());

  return {
    ...part,
    componentId,
    refDes,
    refDesLower,
    searchBlob: Array.from(new Set(tokens)).join(' '),
  };
}

/** Normalize `source` and precompute `searchBlob` for a Faulty Note record. */
export function prepareFaultyNoteRecord(note, fallbackSource = 'SEED') {
  const source = note?.source === 'LOCAL' ? 'LOCAL' : (note?.source || fallbackSource);
  const id = String(note?.id ?? '').trim() || genLocalNoteId();
  const tokens = [
    id,
    note?.title,
    note?.category,
    note?.symptom,
    note?.measurementGuide,
    source,
    ...(Array.isArray(note?.boardModels) ? note.boardModels : []),
    ...(Array.isArray(note?.deviceModels) ? note.deviceModels : []),
    ...(Array.isArray(note?.panicKeywords) ? note.panicKeywords : []),
    ...(Array.isArray(note?.refDes) ? note.refDes : []),
    ...(Array.isArray(note?.suspectedComponents)
      ? note.suspectedComponents.flatMap(sc => [sc?.componentId, sc?.refDes, sc?.role, sc?.boardModel, sc?.notes])
      : []),
  ]
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
    .map(v => String(v).toLowerCase());

  return {
    ...note,
    id,
    source,
    boardModels: Array.isArray(note?.boardModels) ? note.boardModels : [],
    panicKeywords: Array.isArray(note?.panicKeywords) ? note.panicKeywords : [],
    refDes: Array.isArray(note?.refDes) ? note.refDes : [],
    suspectedComponents: Array.isArray(note?.suspectedComponents) ? note.suspectedComponents : [],
    searchBlob: Array.from(new Set(tokens)).join(' '),
  };
}

/** Normalize and precompute lowercase fields for a Donor Board / Part Stock item. */
export function prepareDonorStockRecord(item, fallbackSource = 'SEED') {
  const source = item?.source === 'LOCAL' ? 'LOCAL' : (item?.source || fallbackSource);
  const id = String(item?.id ?? '').trim() || genLocalStockId();
  const partNumber = String(item?.partNumber ?? '').trim();
  const refDes = String(item?.refDes ?? '').trim();
  const qty = Math.max(0, Math.round(Number(item?.qty ?? 0) || 0));
  const condition =
    item?.condition === 'new' || item?.condition === 'pulled' || item?.condition === 'donor_board'
      ? item.condition
      : 'donor_board';

  return {
    ...item,
    id,
    source,
    partNumber,
    partNumberLower: partNumber.toLowerCase(),
    refDes,
    refDesLower: refDes.toLowerCase(),
    boardModel: String(item?.boardModel ?? '').trim().toUpperCase(),
    category: String(item?.category ?? '').trim(),
    package: String(item?.package ?? '').trim(),
    condition,
    qty,
    location: String(item?.location ?? '').trim(),
    notes: String(item?.notes ?? '').trim(),
  };
}

function openTracexDb() {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PARTS)) {
        const partStore = db.createObjectStore(STORE_PARTS, { keyPath: 'componentId' });
        partStore.createIndex('by_refDesLower', 'refDesLower', { unique: false });
        partStore.createIndex('by_boardModel', 'boardModel', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_FAULTY_NOTES)) {
        const noteStore = db.createObjectStore(STORE_FAULTY_NOTES, { keyPath: 'id' });
        noteStore.createIndex('by_category', 'category', { unique: false });
        noteStore.createIndex('by_source', 'source', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_DONOR_STOCK)) {
        const stockStore = db.createObjectStore(STORE_DONOR_STOCK, { keyPath: 'id' });
        stockStore.createIndex('by_boardModel', 'boardModel', { unique: false });
        stockStore.createIndex('by_partNumberLower', 'partNumberLower', { unique: false });
        stockStore.createIndex('by_refDesLower', 'refDesLower', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open tracex_db'));
    };
  });

  return dbPromise;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

async function getStoreAll(storeName) {
  const db = await openTracexDb();
  if (!db) {
    return Array.from(memoryDb[storeName].values()).map(cloneRecord);
  }
  const tx = db.transaction(storeName, 'readonly');
  const rows = await reqToPromise(tx.objectStore(storeName).getAll());
  await txDone(tx);
  return rows;
}

async function getStoreOne(storeName, key) {
  const db = await openTracexDb();
  if (!db) {
    const found = memoryDb[storeName].get(key);
    return found ? cloneRecord(found) : null;
  }
  const tx = db.transaction(storeName, 'readonly');
  const row = await reqToPromise(tx.objectStore(storeName).get(key));
  await txDone(tx);
  return row ?? null;
}

async function putStoreOne(storeName, record) {
  const db = await openTracexDb();
  if (!db) {
    const key = storeName === STORE_PARTS ? record.componentId : storeName === STORE_META ? record.key : record.id;
    memoryDb[storeName].set(key, cloneRecord(record));
    return cloneRecord(record);
  }
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(record);
  await txDone(tx);
  return record;
}

/**
 * Sync `part-index.json` into `tracex_db`, precomputing `refDesLower` and
 * `searchBlob` for every component.
 */
export async function syncPartIndexToIdb(partIndexDoc) {
  const parts = Array.isArray(partIndexDoc?.parts) ? partIndexDoc.parts : [];
  const prepared = parts.map(preparePartRecord);
  const metaRecord = {
    key: 'part_index_meta',
    version: String(partIndexDoc?.version ?? '1.0.0'),
    updatedAt: String(partIndexDoc?.updatedAt ?? new Date().toISOString()),
    boards: Array.isArray(partIndexDoc?.boards) ? partIndexDoc.boards : [],
    syncedAt: new Date().toISOString(),
  };

  const db = await openTracexDb();
  if (!db) {
    memoryDb.parts.clear();
    for (const p of prepared) memoryDb.parts.set(p.componentId, cloneRecord(p));
    memoryDb.meta.set(metaRecord.key, cloneRecord(metaRecord));
    return { count: prepared.length, meta: metaRecord };
  }

  const tx = db.transaction([STORE_PARTS, STORE_META], 'readwrite');
  const partStore = tx.objectStore(STORE_PARTS);
  partStore.clear();
  for (const p of prepared) partStore.put(p);
  tx.objectStore(STORE_META).put(metaRecord);
  await txDone(tx);
  return { count: prepared.length, meta: metaRecord };
}

/**
 * Sync `faulty-notes.json` into `tracex_db` while strictly preserving every
 * existing `source === "LOCAL"` record so JSON updates never overwrite shop notes.
 */
export async function syncFaultyNotesToIdb(faultyNotesDoc) {
  const incomingNotes = Array.isArray(faultyNotesDoc?.notes) ? faultyNotesDoc.notes : [];
  const existingRows = await getStoreAll(STORE_FAULTY_NOTES);
  const existingById = new Map(existingRows.map(r => [r.id, r]));

  const incomingSeedIds = new Set();
  const toPut = [];
  let preservedLocal = 0;

  for (const raw of incomingNotes) {
    const fallback = raw?.source === 'LOCAL' ? 'LOCAL' : 'SEED';
    const rec = prepareFaultyNoteRecord(raw, fallback);
    const prev = existingById.get(rec.id);

    if (prev && prev.source === 'LOCAL') {
      // Never overwrite an existing local shop note during seed sync.
      preservedLocal++;
      continue;
    }

    if (rec.source === 'LOCAL') {
      toPut.push(rec);
    } else {
      incomingSeedIds.add(rec.id);
      toPut.push(rec);
    }
  }

  const toDeleteSeedIds = [];
  for (const prev of existingRows) {
    if (prev.source === 'LOCAL') {
      continue;
    }
    if (!incomingSeedIds.has(prev.id)) {
      toDeleteSeedIds.push(prev.id);
    }
  }

  const metaRecord = {
    key: 'faulty_notes_meta',
    version: String(faultyNotesDoc?.version ?? '1.0.0'),
    updatedAt: String(faultyNotesDoc?.updatedAt ?? new Date().toISOString()),
    categories: Array.isArray(faultyNotesDoc?.categories) ? faultyNotesDoc.categories : [],
    syncedAt: new Date().toISOString(),
  };

  const db = await openTracexDb();
  if (!db) {
    for (const delId of toDeleteSeedIds) memoryDb.faulty_notes.delete(delId);
    for (const rec of toPut) memoryDb.faulty_notes.set(rec.id, cloneRecord(rec));
    memoryDb.meta.set(metaRecord.key, cloneRecord(metaRecord));
    return {
      upserted: toPut.length,
      deletedSeed: toDeleteSeedIds.length,
      preservedLocal,
      total: memoryDb.faulty_notes.size,
      meta: metaRecord,
    };
  }

  const tx = db.transaction([STORE_FAULTY_NOTES, STORE_META], 'readwrite');
  const noteStore = tx.objectStore(STORE_FAULTY_NOTES);
  for (const delId of toDeleteSeedIds) noteStore.delete(delId);
  for (const rec of toPut) noteStore.put(rec);
  tx.objectStore(STORE_META).put(metaRecord);
  await txDone(tx);

  const finalCount = existingRows.length - toDeleteSeedIds.length + toPut.filter(r => !existingById.has(r.id)).length;
  return {
    upserted: toPut.length,
    deletedSeed: toDeleteSeedIds.length,
    preservedLocal,
    total: finalCount,
    meta: metaRecord,
  };
}

/**
 * Create or update a Faulty Note (defaults to `source: "LOCAL"` so shop notes
 * are protected from future seed JSON syncs).
 */
export async function upsertFaultyNote(note) {
  const prepared = prepareFaultyNoteRecord(
    {
      ...note,
      source: note?.source === 'SEED' ? 'SEED' : 'LOCAL',
      updatedAt: new Date().toISOString(),
    },
    'LOCAL',
  );
  return putStoreOne(STORE_FAULTY_NOTES, prepared);
}

/**
 * Delete a Faulty Note. Rejects deletion of non-`LOCAL` (seed) notes unless
 * `{ allowSeedDelete: true }` is explicitly supplied.
 */
export async function deleteFaultyNote(id, options = {}) {
  const allowSeedDelete = options?.allowSeedDelete === true;
  const existing = await getStoreOne(STORE_FAULTY_NOTES, id);
  if (!existing) {
    return { deleted: false, id, reason: 'not_found' };
  }
  if (existing.source !== 'LOCAL' && !allowSeedDelete) {
    const err = new Error(`Refusing to delete protected ${existing.source} note "${id}". Pass { allowSeedDelete: true } to override.`);
    err.code = 'SEED_NOTE_PROTECTED';
    throw err;
  }

  const db = await openTracexDb();
  if (!db) {
    memoryDb.faulty_notes.delete(id);
    return { deleted: true, id, source: existing.source };
  }
  const tx = db.transaction(STORE_FAULTY_NOTES, 'readwrite');
  tx.objectStore(STORE_FAULTY_NOTES).delete(id);
  await txDone(tx);
  return { deleted: true, id, source: existing.source };
}

export async function getAllParts() {
  return getStoreAll(STORE_PARTS);
}

export async function getAllFaultyNotes() {
  return getStoreAll(STORE_FAULTY_NOTES);
}

export async function getPartIndexMeta() {
  return getStoreOne(STORE_META, 'part_index_meta');
}

export async function getFaultyNotesMeta() {
  return getStoreOne(STORE_META, 'faulty_notes_meta');
}

/**
 * Fast Part Query against precomputed `refDesLower` and `searchBlob`.
 */
export async function searchPartsInIdb(query = '', options = {}) {
  const all = await getAllParts();
  const q = String(query ?? '').trim().toLowerCase();
  const boardFilter = String(options?.boardModel ?? '').trim().toUpperCase();
  const limit = typeof options?.limit === 'number' && options.limit > 0 ? options.limit : 60;

  const filtered = [];
  for (const part of all) {
    if (boardFilter && String(part.boardModel ?? '').toUpperCase() !== boardFilter) {
      continue;
    }
    if (!q) {
      filtered.push({ part, rank: 3 });
      continue;
    }
    const refLower = part.refDesLower ?? String(part.refDes ?? '').toLowerCase();
    const blob = part.searchBlob ?? '';
    if (refLower === q) filtered.push({ part, rank: 0 });
    else if (refLower.startsWith(q)) filtered.push({ part, rank: 1 });
    else if (refLower.includes(q)) filtered.push({ part, rank: 2 });
    else if (blob.includes(q)) filtered.push({ part, rank: 3 });
  }

  filtered.sort(
    (a, b) =>
      a.rank - b.rank ||
      String(a.part.refDes ?? '').localeCompare(String(b.part.refDes ?? '')) ||
      String(a.part.boardModel ?? '').localeCompare(String(b.part.boardModel ?? '')),
  );
  return filtered.slice(0, limit).map(entry => entry.part);
}

/**
 * Sync `donor-stock.json` into `tracex_db`, preserving all existing
 * `source === "LOCAL"` records so seed updates never overwrite shop inventory.
 */
export async function syncDonorStockToIdb(donorStockDoc) {
  const incoming = Array.isArray(donorStockDoc?.items) ? donorStockDoc.items : [];
  const existingRows = await getStoreAll(STORE_DONOR_STOCK);
  const existingById = new Map(existingRows.map(r => [r.id, r]));

  const incomingSeedIds = new Set();
  const toPut = [];
  let preservedLocal = 0;

  for (const raw of incoming) {
    const fallback = raw?.source === 'LOCAL' ? 'LOCAL' : 'SEED';
    const rec = prepareDonorStockRecord(raw, fallback);
    const prev = existingById.get(rec.id);

    if (prev && prev.source === 'LOCAL') {
      preservedLocal++;
      continue;
    }

    if (rec.source === 'LOCAL') {
      toPut.push(rec);
    } else {
      incomingSeedIds.add(rec.id);
      toPut.push(rec);
    }
  }

  const toDeleteSeedIds = [];
  for (const prev of existingRows) {
    if (prev.source === 'LOCAL') continue;
    if (!incomingSeedIds.has(prev.id)) {
      toDeleteSeedIds.push(prev.id);
    }
  }

  const db = await openTracexDb();
  if (!db) {
    for (const delId of toDeleteSeedIds) memoryDb.donor_stock.delete(delId);
    for (const rec of toPut) memoryDb.donor_stock.set(rec.id, cloneRecord(rec));
    return {
      upserted: toPut.length,
      deletedSeed: toDeleteSeedIds.length,
      preservedLocal,
      total: memoryDb.donor_stock.size,
    };
  }

  const tx = db.transaction(STORE_DONOR_STOCK, 'readwrite');
  const stockStore = tx.objectStore(STORE_DONOR_STOCK);
  for (const delId of toDeleteSeedIds) stockStore.delete(delId);
  for (const rec of toPut) stockStore.put(rec);
  await txDone(tx);

  const total = existingRows.length - toDeleteSeedIds.length + toPut.filter(r => !existingById.has(r.id)).length;
  return { upserted: toPut.length, deletedSeed: toDeleteSeedIds.length, preservedLocal, total };
}

/** Create or update a Donor Board / Part Stock item (defaults to `LOCAL`). */
export async function upsertDonorStockItem(item) {
  const prepared = prepareDonorStockRecord(
    {
      ...item,
      source: item?.source === 'SEED' ? 'SEED' : 'LOCAL',
    },
    'LOCAL',
  );
  return putStoreOne(STORE_DONOR_STOCK, prepared);
}

/** Delete a Donor Stock item (rejects non-`LOCAL` unless `allowSeedDelete: true`). */
export async function deleteDonorStockItem(id, options = {}) {
  const allowSeedDelete = options?.allowSeedDelete === true;
  const existing = await getStoreOne(STORE_DONOR_STOCK, id);
  if (!existing) return { deleted: false, id, reason: 'not_found' };
  if (existing.source !== 'LOCAL' && !allowSeedDelete) {
    const err = new Error(`Refusing to delete protected ${existing.source} stock item "${id}". Pass { allowSeedDelete: true } to override.`);
    err.code = 'SEED_STOCK_PROTECTED';
    throw err;
  }

  const db = await openTracexDb();
  if (!db) {
    memoryDb.donor_stock.delete(id);
    return { deleted: true, id, source: existing.source };
  }
  const tx = db.transaction(STORE_DONOR_STOCK, 'readwrite');
  tx.objectStore(STORE_DONOR_STOCK).delete(id);
  await txDone(tx);
  return { deleted: true, id, source: existing.source };
}

export async function getAllDonorStock() {
  return getStoreAll(STORE_DONOR_STOCK);
}

function pnFamily(pn) {
  const clean = String(pn ?? '').trim().toUpperCase();
  const base = clean.split(/[-_]/)[0] || clean;
  return base.replace(/[A-Z]+$/, '');
}

/**
 * Cross-match a target part against shop stock and donor boards with package
 * and electrical-rating safety guidance.
 */
export function findDonorMatches(targetPart, stockItems = []) {
  if (!targetPart || !Array.isArray(stockItems) || stockItems.length === 0) return [];
  const targetPn = String(targetPart.partNumber ?? '').trim().toUpperCase();
  const targetFamily = pnFamily(targetPn);
  const targetCat = String(targetPart.category ?? '').trim().toLowerCase();
  const targetPkg = String(targetPart.package ?? '').trim().toUpperCase();
  const targetAliases = new Set(
    (Array.isArray(targetPart.aliases) ? targetPart.aliases : []).map(a => String(a).trim().toUpperCase()),
  );

  const matches = [];
  for (const item of stockItems) {
    const itemPn = String(item.partNumber ?? '').trim().toUpperCase();
    const itemFamily = pnFamily(itemPn);
    const itemCat = String(item.category ?? '').trim().toLowerCase();
    const itemPkg = String(item.package ?? '').trim().toUpperCase();
    const samePkg = Boolean(targetPkg && itemPkg && targetPkg === itemPkg);
    const pkgMismatch = Boolean(targetPkg && itemPkg && targetPkg !== itemPkg);

    let matchLevel = null;
    if (targetPn && itemPn && targetPn === itemPn) {
      matchLevel = 'exact_pn';
    } else if (
      (targetFamily && itemFamily && targetFamily.length >= 4 && targetFamily === itemFamily) ||
      (itemPn && targetAliases.has(itemPn)) ||
      (targetPn && itemPn && (itemPn.startsWith(targetPn) || targetPn.startsWith(itemPn)))
    ) {
      matchLevel = 'family_alias';
    } else if (targetCat && itemCat && targetCat === itemCat && samePkg) {
      matchLevel = 'category_pkg';
    } else if (targetCat && itemCat && targetCat === itemCat) {
      matchLevel = 'category_only';
    }

    if (!matchLevel) continue;

    let safetyStatus = 'safe';
    let safetyNote = 'Exact part number & package match — check polarity/pin 1.';
    if (pkgMismatch) {
      safetyStatus = 'package_mismatch';
      safetyNote = `Package mismatch (${item.package || '?'} vs ${targetPart.package || '?'}) — do not drop-in.`;
    } else if (matchLevel === 'exact_pn') {
      if (item.condition === 'donor_board' || item.condition === 'pulled') {
        safetyStatus = 'verify_rating';
        safetyNote = 'Pulled/donor part — verify diode readings before installing.';
      }
    } else if (matchLevel === 'family_alias') {
      safetyStatus = 'verify_rating';
      safetyNote = 'Same IC family — verify revision suffix & pinout compatibility.';
    } else if (matchLevel === 'category_pkg') {
      safetyStatus = 'verify_rating';
      safetyNote = 'Same category & package — confirm capacitance/resistance & voltage rating.';
    } else {
      safetyStatus = 'verify_rating';
      safetyNote = 'Same category only — check footprint and electrical datasheet.';
    }

    matches.push({ item, matchLevel, safetyStatus, safetyNote });
  }

  const order = { exact_pn: 0, family_alias: 1, category_pkg: 2, category_only: 3 };
  matches.sort((a, b) => order[a.matchLevel] - order[b.matchLevel] || (b.item.qty || 0) - (a.item.qty || 0));
  return matches;
}

