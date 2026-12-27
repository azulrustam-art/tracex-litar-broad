import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./pdf-store', () => ({
  pdfStore: {
    countTextMatches: vi.fn(() => {
      throw new Error('pdf index unavailable');
    }),
  },
}));

import {
  PARTIAL_INDEX_STORAGE_KEY,
  R2_BUCKET_NAME,
  R2_BUCKET_PREFIXES,
  R2_BUCKET_USAGE_LABEL,
  buildFolderTreeFromFiles,
  defaultPartialIndexPrefs,
  detectIndexedPrefixes,
  fileMatchesPrefix,
  loadPartialIndexPrefs,
  mergePartialPrefixRoots,
  mergePrefixFiles,
  normalizePrefix,
  savePartialIndexPrefs,
  sortFolderNode,
} from './partial-index-config';
import { countInBoardTab, countInPdf } from './cross-target-search';
import { databankStore, type DatabankFile } from './databank-store';

function makeFile(id: number, path: string): DatabankFile {
  const filename = path.split('/').pop() ?? path;
  return {
    id,
    path,
    filename,
    extension: filename.includes('.') ? filename.split('.').pop() ?? '' : '',
    file_type: filename.endsWith('.pdf') ? 'pdf' : 'board',
    size: 1024,
    mod_time: 0,
    scan_time: 0,
    board_number: '',
    manufacturer: '',
    model: '',
    format_id: '',
    part_count: null,
    net_count: null,
    donor_pool: false,
    has_preview: false,
    board_manufacturer: '',
    resolution_status: '',
  };
}

describe('partial-index-config', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PARTIAL_INDEX_STORAGE_KEY);
    }
    vi.restoreAllMocks();
  });

  it('exposes public R2 bucket metadata without credentials', () => {
    expect(R2_BUCKET_NAME).toBe('tracex');
    expect(R2_BUCKET_USAGE_LABEL).toBe('53.37 GB');
    expect(R2_BUCKET_PREFIXES).toEqual([
      'Computers/',
      'Drones/',
      'Game Consoles/',
      'Phones/',
    ]);
  });

  it('normalizes safe relative prefixes and rejects traversal/absolute paths', () => {
    expect(normalizePrefix('Phones')).toBe('Phones/');
    expect(normalizePrefix('Phones/')).toBe('Phones/');
    expect(normalizePrefix('Game Consoles')).toBe('Game Consoles/');
    expect(normalizePrefix('  Computers\\MacBook\\  ')).toBe('Computers/MacBook/');

    expect(normalizePrefix('')).toBeNull();
    expect(normalizePrefix('   ')).toBeNull();
    expect(normalizePrefix('../secret')).toBeNull();
    expect(normalizePrefix('Phones/../Computers')).toBeNull();
    expect(normalizePrefix('./Phones')).toBeNull();
    expect(normalizePrefix('/abs/path')).toBeNull();
    expect(normalizePrefix('C:/Windows')).toBeNull();
    expect(normalizePrefix('bad\0name')).toBeNull();
  });

  it('matches file paths against prefixes case-insensitively and across separators', () => {
    expect(fileMatchesPrefix('Phones/iPhone15/820-001.brd', 'Phones/')).toBe(true);
    expect(fileMatchesPrefix('phones\\iPhone15\\820-001.brd', 'Phones')).toBe(true);
    expect(fileMatchesPrefix('/Phones/iPhone15/820-001.brd', 'Phones/')).toBe(true);
    expect(fileMatchesPrefix('Computers/MacBook/820-02020.brd', 'Phones/')).toBe(false);
    expect(fileMatchesPrefix('Phones/iPhone15/820-001.brd', '../Phones')).toBe(false);
  });

  it('detects canonical indexed prefixes present in loaded file rows', () => {
    const files = [
      makeFile(1, 'Phones/iPhone15/board.brd'),
      makeFile(2, 'computers/MacBook/820-02020.fz'),
      makeFile(3, 'Other/misc.pdf'),
    ];
    expect(detectIndexedPrefixes(files)).toEqual(['Computers/', 'Phones/']);
    expect(detectIndexedPrefixes([])).toEqual([]);
  });

  it('replaces only the targeted prefix and deduplicates incoming rows', () => {
    const existing = [
      makeFile(1, 'Computers/MacBook/a.brd'),
      makeFile(2, 'Phones/Old/old.brd'),
    ];
    const incoming = [
      makeFile(3, 'Phones/New/new.brd'),
      makeFile(4, 'phones/new/new.brd'),
      makeFile(5, 'Computers/MacBook/a.brd'),
    ];
    const merged = mergePrefixFiles(existing, incoming, 'Phones/');
    expect(merged.map((f) => f.path)).toEqual([
      'Computers/MacBook/a.brd',
      'Phones/New/new.brd',
    ]);
  });

  it('builds a sorted nested FolderNode tree from partial file rows', () => {
    const files = [
      makeFile(1, 'Phones/iPhone15/z.brd'),
      makeFile(2, 'Phones/iPhone15/a.pdf'),
      makeFile(3, 'Computers/MacBook/m.brd'),
    ];
    const tree = buildFolderTreeFromFiles(files, 'Library');
    expect(tree.name).toBe('Library');
    expect(tree.children?.map((c) => c.name)).toEqual(['Computers', 'Phones']);
    const iphoneDir = tree.children?.[1].children?.[0];
    expect(iphoneDir?.name).toBe('iPhone15');
    expect(iphoneDir?.files?.map((f) => f.filename)).toEqual(['a.pdf', 'z.brd']);
  });

  it('injects the 4 canonical R2 prefix roots and sorts all nested folders A–Z', () => {
    const emptyTree = mergePartialPrefixRoots(null, []);
    expect(emptyTree.children?.map((c) => c.name)).toEqual([
      'Computers',
      'Drones',
      'Game Consoles',
      'Phones',
    ]);

    const rawFiles = [
      makeFile(1, 'Phones/Xiaomi/mi.brd'),
      makeFile(2, 'Phones/asus/zen.brd'),
      makeFile(3, 'Phones/iPhone/15.brd'),
      makeFile(4, 'Phones/SAMSUNG/s24.brd'),
    ];
    const merged = mergePartialPrefixRoots(null, rawFiles);
    expect(merged.children?.map((c) => c.name)).toEqual([
      'Computers',
      'Drones',
      'Game Consoles',
      'Phones',
    ]);
    const phones = merged.children?.find((c) => c.name === 'Phones');
    expect(phones?.children?.map((c) => c.name)).toEqual([
      'asus',
      'iPhone',
      'SAMSUNG',
      'Xiaomi',
    ]);

    const unsorted = sortFolderNode({
      name: '/',
      path: '',
      children: [
        { name: 'zDir', path: 'zDir', children: [], files: [] },
        { name: 'Alpha', path: 'Alpha', children: [], files: [] },
      ],
      files: [],
    });
    expect(unsorted.children?.map((c) => c.name)).toEqual(['Alpha', 'zDir']);
  });

  it('persists partial index prefs and always keeps autoRescanOnStartup disabled', () => {
    const defaults = defaultPartialIndexPrefs();
    expect(defaults.enabled).toBe(true);
    expect(defaults.autoRescanOnStartup).toBe(false);

    if (typeof localStorage !== 'undefined') {
      savePartialIndexPrefs({
        enabled: true,
        autoRescanOnStartup: true,
        indexedPrefixes: ['Phones/'],
        lastPrefixScanAt: { 'Phones/': 1700000000000 },
      });
      const loaded = loadPartialIndexPrefs();
      expect(loaded.enabled).toBe(true);
      expect(loaded.autoRescanOnStartup).toBe(false);
      expect(loaded.indexedPrefixes).toEqual(['Phones/']);
      expect(loaded.lastPrefixScanAt['Phones/']).toBe(1700000000000);

      localStorage.setItem(PARTIAL_INDEX_STORAGE_KEY, '{invalid json');
      expect(loadPartialIndexPrefs()).toEqual(defaults);
    }
  });

  it('defaults databankStore to partial index mode with auto-scan off', () => {
    expect(databankStore.partialIndexEnabled).toBe(true);
    expect(databankStore.partialIndexState.autoRescanOnStartup).toBe(false);
    expect(databankStore.partialIndexState.bucketName).toBe('tracex');
    expect(databankStore.partialIndexState.usageLabel).toBe('53.37 GB');
  });

  it('handles cross-target search safely when index/tabs/PDFs are empty', () => {
    expect(countInBoardTab('U1000', 9999)).toBe(0);
    expect(countInPdf('U1000', 'nonexistent.pdf')).toBe(0);
  });

  it('handles invalid or unavailable manual prefix scans cleanly without throwing', async () => {
    await databankStore.triggerPrefixScan('../escape');
    expect(databankStore.partialIndexState.lastError).toBeTruthy();
    expect(databankStore.partialIndexState.scanningPrefix).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await databankStore.triggerPrefixScan('Phones/');
    expect(databankStore.partialIndexState.scanningPrefix).toBeNull();
  });
});
