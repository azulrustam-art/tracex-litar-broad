/**
 * Async React hook that loads `part-index.json`, `faulty-notes.json`, and
 * `donor-stock.json` into IndexedDB (`tracex_db`), preserves local shop items
 * across seed syncs, listens for cross-panel `'tracex-db-updated'` events, and
 * exposes reactive database actions for Panic Full, Faulty Notes, Part Query,
 * and Donor Board Stock.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import partIndexSeed from '../data/part-index.json';
import faultyNotesSeed from '../data/faulty-notes.json';
import donorStockSeed from '../data/donor-stock.json';
import {
  deleteDonorStockItem as deleteDonorStockItemIdb,
  deleteFaultyNote as deleteFaultyNoteIdb,
  findDonorMatches,
  getAllDonorStock,
  getAllFaultyNotes,
  getAllParts,
  getFaultyNotesMeta,
  getPartIndexMeta,
  searchPartsInIdb,
  syncDonorStockToIdb,
  syncFaultyNotesToIdb,
  syncPartIndexToIdb,
  upsertDonorStockItem as upsertDonorStockItemIdb,
  upsertFaultyNote as upsertFaultyNoteIdb,
} from '../db/tracexIdb.js';

function notifyDbUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tracex-db-updated'));
  }
}

export function useTraceXDatabases() {
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [parts, setParts] = useState([]);
  const [boards, setBoards] = useState([]);
  const [notes, setNotes] = useState([]);
  const [donorStock, setDonorStock] = useState([]);
  const [categories, setCategories] = useState([]);
  const [versions, setVersions] = useState({ parts: '', notes: '' });

  const refreshFromIdb = useCallback(async () => {
    const [loadedParts, loadedNotes, loadedStock, partMeta, notesMeta] = await Promise.all([
      getAllParts(),
      getAllFaultyNotes(),
      getAllDonorStock(),
      getPartIndexMeta(),
      getFaultyNotesMeta(),
    ]);
    setParts(loadedParts);
    setBoards(partMeta?.boards ?? partIndexSeed.boards ?? []);
    setNotes(loadedNotes);
    setDonorStock(loadedStock);
    setCategories(notesMeta?.categories ?? faultyNotesSeed.categories ?? []);
    setVersions({
      parts: partMeta?.version ?? partIndexSeed.version ?? '',
      notes: notesMeta?.version ?? faultyNotesSeed.version ?? '',
    });
  }, []);

  const loadAndSync = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([
        syncPartIndexToIdb(partIndexSeed),
        syncFaultyNotesToIdb(faultyNotesSeed),
        syncDonorStockToIdb(donorStockSeed),
      ]);
      await refreshFromIdb();
      setReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setReady(false);
    } finally {
      setLoading(false);
    }
  }, [refreshFromIdb]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await Promise.all([
          syncPartIndexToIdb(partIndexSeed),
          syncFaultyNotesToIdb(faultyNotesSeed),
          syncDonorStockToIdb(donorStockSeed),
        ]);
        const [loadedParts, loadedNotes, loadedStock, partMeta, notesMeta] = await Promise.all([
          getAllParts(),
          getAllFaultyNotes(),
          getAllDonorStock(),
          getPartIndexMeta(),
          getFaultyNotesMeta(),
        ]);
        if (!active) return;
        setParts(loadedParts);
        setBoards(partMeta?.boards ?? partIndexSeed.boards ?? []);
        setNotes(loadedNotes);
        setDonorStock(loadedStock);
        setCategories(notesMeta?.categories ?? faultyNotesSeed.categories ?? []);
        setVersions({
          parts: partMeta?.version ?? partIndexSeed.version ?? '',
          notes: notesMeta?.version ?? faultyNotesSeed.version ?? '',
        });
        setReady(true);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onUpdated = () => {
      void refreshFromIdb();
    };
    window.addEventListener('tracex-db-updated', onUpdated);
    return () => window.removeEventListener('tracex-db-updated', onUpdated);
  }, [refreshFromIdb]);

  const upsertNote = useCallback(async (note) => {
    const saved = await upsertFaultyNoteIdb(note);
    await refreshFromIdb();
    notifyDbUpdated();
    return saved;
  }, [refreshFromIdb]);

  const deleteNote = useCallback(async (id, options = {}) => {
    const res = await deleteFaultyNoteIdb(id, options);
    await refreshFromIdb();
    notifyDbUpdated();
    return res;
  }, [refreshFromIdb]);

  const upsertDonorItem = useCallback(async (item) => {
    const saved = await upsertDonorStockItemIdb(item);
    await refreshFromIdb();
    notifyDbUpdated();
    return saved;
  }, [refreshFromIdb]);

  const deleteDonorItem = useCallback(async (id, options = {}) => {
    const res = await deleteDonorStockItemIdb(id, options);
    await refreshFromIdb();
    notifyDbUpdated();
    return res;
  }, [refreshFromIdb]);

  const searchParts = useCallback(async (query, options = {}) => {
    return searchPartsInIdb(query, options);
  }, []);

  const partIndexDoc = useMemo(
    () => ({
      version: versions.parts || partIndexSeed.version,
      updatedAt: partIndexSeed.updatedAt,
      boards,
      parts,
    }),
    [boards, parts, versions.parts],
  );

  const faultyNotesDoc = useMemo(
    () => ({
      version: versions.notes || faultyNotesSeed.version,
      updatedAt: faultyNotesSeed.updatedAt,
      categories,
      notes,
    }),
    [categories, notes, versions.notes],
  );

  return {
    loading,
    ready,
    error,
    parts,
    boards,
    notes,
    donorStock,
    categories,
    partIndexDoc,
    faultyNotesDoc,
    searchParts,
    findDonorMatches,
    upsertNote,
    deleteNote,
    upsertDonorItem,
    deleteDonorItem,
    reload: loadAndSync,
  };
}
