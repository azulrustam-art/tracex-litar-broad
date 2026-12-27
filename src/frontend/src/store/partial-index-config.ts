import type { DatabankFile, FolderNode } from './databank-store';

/** Public display metadata for the Cloudflare R2 `tracex` library bucket.
 *  Contains zero secrets or credentials. */
export const R2_BUCKET_NAME = 'tracex';
export const R2_BUCKET_USAGE_LABEL = '53.37 GB';
export const R2_BUCKET_PREFIXES = [
  'Computers/',
  'Drones/',
  'Game Consoles/',
  'Phones/',
] as const;

export type R2LibraryPrefix = (typeof R2_BUCKET_PREFIXES)[number];

export const PARTIAL_INDEX_STORAGE_KEY = 'tracex-partial-index-v1';

export interface PartialIndexPrefs {
  enabled: boolean;
  autoRescanOnStartup: boolean;
  indexedPrefixes: string[];
  lastPrefixScanAt: Record<string, number>;
}

export interface PartialIndexState extends PartialIndexPrefs {
  bucketName: string;
  usageLabel: string;
  availablePrefixes: readonly string[];
  scanningPrefix: string | null;
  lastError: string | null;
}

/** Normalize a relative folder prefix (e.g. `"Phones"` -> `"Phones/"`).
 *  Rejects empty values, absolute paths, null bytes, and `..` traversal. */
export function normalizePrefix(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('\0')) return null;
  // Reject explicit leading slashes / Windows drive prefixes (e.g. C:/...)
  if (cleaned.startsWith('/') || /^[A-Za-z]:/.test(cleaned)) return null;
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === '.' || part === '..') return null;
  }
  cleaned = parts.join('/');
  return `${cleaned}/`;
}

/** Case-insensitive prefix check across forward/back slashes. */
export function fileMatchesPrefix(filePath: string, prefix: string): boolean {
  const normPrefix = normalizePrefix(prefix);
  if (!normPrefix) return false;
  const normPath = (filePath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  return normPath.toLowerCase().startsWith(normPrefix.toLowerCase());
}

/** Return canonical prefixes present among loaded library file rows. */
export function detectIndexedPrefixes(
  files: readonly Pick<DatabankFile, 'path'>[],
  knownPrefixes: readonly string[] = R2_BUCKET_PREFIXES,
): string[] {
  if (!Array.isArray(files) || files.length === 0) return [];
  const found = new Set<string>();
  const normalizedKnown = knownPrefixes
    .map((p) => ({ raw: p, lower: (normalizePrefix(p) ?? '').toLowerCase() }))
    .filter((entry) => entry.lower.length > 0);
  for (const f of files) {
    const p = (f?.path ?? '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (!p) continue;
    for (const k of normalizedKnown) {
      if (p.startsWith(k.lower)) {
        found.add(k.raw);
        break;
      }
    }
  }
  return knownPrefixes.filter((p) => found.has(p));
}

/** Replace only rows matching `prefix`, preserving rows from all other prefixes.
 *  Deduplicates incoming rows by normalized lowercase path. */
export function mergePrefixFiles(
  existing: readonly DatabankFile[],
  incoming: readonly DatabankFile[],
  prefix: string,
): DatabankFile[] {
  const normPrefix = normalizePrefix(prefix);
  if (!normPrefix) return [...existing];
  const kept = existing.filter((f) => !fileMatchesPrefix(f?.path ?? '', normPrefix));
  const seen = new Set(kept.map((f) => (f?.path ?? '').replace(/\\/g, '/').toLowerCase()));
  const merged: DatabankFile[] = [...kept];
  for (const f of incoming) {
    if (!f || typeof f.path !== 'string') continue;
    const key = f.path.replace(/\\/g, '/').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(f);
  }
  return merged;
}

/** Build a nested `FolderNode` tree embedding `files` (used after partial prefix merges). */
export function buildFolderTreeFromFiles(
  files: readonly DatabankFile[],
  rootName: string,
): FolderNode {
  const root: FolderNode = { name: rootName || '/', path: '', children: [], files: [] };
  const dirs = new Map<string, FolderNode>([['', root]]);

  const ensureDir = (dirPath: string): FolderNode => {
    const existing = dirs.get(dirPath);
    if (existing) return existing;
    const slash = dirPath.lastIndexOf('/');
    const parent = slash < 0 ? root : ensureDir(dirPath.slice(0, slash));
    const node: FolderNode = {
      name: dirPath.slice(slash + 1),
      path: dirPath,
      children: [],
      files: [],
    };
    parent.children!.push(node);
    dirs.set(dirPath, node);
    return node;
  };

  for (const f of files) {
    const normPath = (f?.path ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    const slash = normPath.lastIndexOf('/');
    const dir = slash >= 0 ? normPath.slice(0, slash) : '';
    const node = ensureDir(dir);
    (node.files ||= []).push(f);
  }

  const sortNode = (node: FolderNode) => {
    if (node.children) {
      node.children.sort((a, b) => a.name.localeCompare(b.name));
      for (const child of node.children) sortNode(child);
    }
    if (node.files) {
      node.files.sort((a, b) => (a.filename ?? '').localeCompare(b.filename ?? ''));
    }
  };
  sortNode(root);
  return root;
}

/** Return a shallow-cloned folder tree with children and files sorted A–Z (case-insensitive). */
export function sortFolderNode(node: FolderNode): FolderNode {
  const children = Array.isArray(node.children)
    ? [...node.children]
        .map((c) => sortFolderNode(c))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    : [];
  const files = Array.isArray(node.files)
    ? [...node.files].sort((a, b) =>
        (a.filename ?? '').localeCompare(b.filename ?? '', undefined, { sensitivity: 'base' }),
      )
    : [];
  return {
    ...node,
    children,
    files,
  };
}

/** Merge canonical R2 partial-index root folders (`Computers`, `Drones`, `Game Consoles`, `Phones`)
 *  into an existing FolderNode tree (or build one from `files`), sorted recursively A–Z. */
export function mergePartialPrefixRoots(
  tree: FolderNode | null,
  files: readonly DatabankFile[],
  availablePrefixes: readonly string[] = R2_BUCKET_PREFIXES,
): FolderNode {
  const base: FolderNode = tree
    ? {
        ...tree,
        name: tree.name || '/',
        path: tree.path ?? '',
        children: Array.isArray(tree.children) ? [...tree.children] : [],
        files: Array.isArray(tree.files) ? [...tree.files] : [],
      }
    : files.length > 0
      ? buildFolderTreeFromFiles(files, '/')
      : { name: '/', path: '', children: [], files: [] };

  const existingByLower = new Map<string, FolderNode>();
  const children: FolderNode[] = [];
  for (const child of base.children ?? []) {
    const key = (child.name || '').trim().toLowerCase();
    if (!key) continue;
    existingByLower.set(key, child);
    children.push(child);
  }

  for (const rawPrefix of availablePrefixes) {
    const clean = (normalizePrefix(rawPrefix) ?? rawPrefix).replace(/\/+$/, '');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!existingByLower.has(key)) {
      const placeholder: FolderNode = {
        name: clean,
        path: clean,
        children: [],
        files: [],
      };
      existingByLower.set(key, placeholder);
      children.push(placeholder);
    }
  }

  return sortFolderNode({
    ...base,
    name: base.name || '/',
    path: base.path ?? '',
    children,
  });
}

/** Return default partial-index preferences (auto full startup rescan disabled). */
export function defaultPartialIndexPrefs(): PartialIndexPrefs {
  return {
    enabled: true,
    autoRescanOnStartup: false,
    indexedPrefixes: [],
    lastPrefixScanAt: {},
  };
}

/** Load persisted partial-index preferences safely (never throws). */
export function loadPartialIndexPrefs(): PartialIndexPrefs {
  const defaults = defaultPartialIndexPrefs();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(PARTIAL_INDEX_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PartialIndexPrefs>;
    const indexed = Array.isArray(parsed.indexedPrefixes)
      ? parsed.indexedPrefixes
          .map((p) => normalizePrefix(String(p)))
          .filter((p): p is string => p !== null)
      : [];
    const lastScan: Record<string, number> = {};
    if (parsed.lastPrefixScanAt && typeof parsed.lastPrefixScanAt === 'object') {
      for (const [k, v] of Object.entries(parsed.lastPrefixScanAt)) {
        const nk = normalizePrefix(k);
        if (nk && typeof v === 'number' && Number.isFinite(v)) {
          lastScan[nk] = v;
        }
      }
    }
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      autoRescanOnStartup: false,
      indexedPrefixes: [...new Set(indexed)],
      lastPrefixScanAt: lastScan,
    };
  } catch {
    return defaults;
  }
}

/** Persist partial-index preferences safely (never throws). */
export function savePartialIndexPrefs(prefs: PartialIndexPrefs): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      PARTIAL_INDEX_STORAGE_KEY,
      JSON.stringify({
        enabled: prefs.enabled,
        autoRescanOnStartup: false,
        indexedPrefixes: prefs.indexedPrefixes,
        lastPrefixScanAt: prefs.lastPrefixScanAt,
      }),
    );
  } catch {
    /* private mode or quota exceeded */
  }
}

export function createInitialPartialIndexState(): PartialIndexState {
  const prefs = loadPartialIndexPrefs();
  return {
    ...prefs,
    bucketName: R2_BUCKET_NAME,
    usageLabel: R2_BUCKET_USAGE_LABEL,
    availablePrefixes: R2_BUCKET_PREFIXES,
    scanningPrefix: null,
    lastError: null,
  };
}
