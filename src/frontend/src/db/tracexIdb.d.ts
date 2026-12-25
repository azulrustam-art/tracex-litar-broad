import type {
  BoardMeta,
  FaultyNote,
  FaultyNoteCategory,
  FaultyNotesDoc,
  PartIndexDoc,
  PartIndexItem,
} from '../lib/panicMatcher';

export const DB_NAME: string;
export const DB_VERSION: number;
export const STORE_PARTS: string;
export const STORE_FAULTY_NOTES: string;
export const STORE_DONOR_STOCK: string;
export const STORE_META: string;

export interface PartIndexMeta {
  key: string;
  version: string;
  updatedAt: string;
  boards: BoardMeta[];
  syncedAt: string;
}

export interface FaultyNotesMeta {
  key: string;
  version: string;
  updatedAt: string;
  categories: FaultyNoteCategory[];
  syncedAt: string;
}

export interface DonorStockItem {
  id: string;
  partNumber: string;
  partNumberLower?: string;
  refDes: string;
  refDesLower?: string;
  boardModel: string;
  category: string;
  package: string;
  condition: 'new' | 'pulled' | 'donor_board';
  qty: number;
  location: string;
  notes: string;
  source: 'SEED' | 'LOCAL' | string;
}

export interface DonorStockDoc {
  version: string;
  updatedAt: string;
  items: DonorStockItem[];
}

export interface DonorMatchResult {
  item: DonorStockItem;
  matchLevel: 'exact_pn' | 'family_alias' | 'category_pkg' | 'category_only';
  safetyStatus: 'safe' | 'verify_rating' | 'package_mismatch';
  safetyNote: string;
}

export interface SyncPartsResult {
  count: number;
  meta: PartIndexMeta;
}

export interface SyncNotesResult {
  upserted: number;
  deletedSeed: number;
  preservedLocal: number;
  total: number;
  meta: FaultyNotesMeta;
}

export interface SyncDonorStockResult {
  upserted: number;
  deletedSeed: number;
  preservedLocal: number;
  total: number;
}

export interface DeleteNoteOptions {
  allowSeedDelete?: boolean;
}

export interface DeleteNoteResult {
  deleted: boolean;
  id: string;
  source?: string;
  reason?: string;
}

export interface SearchPartsOptions {
  boardModel?: string;
  limit?: number;
}

export function resetMemoryDbForTests(): void;
export function preparePartRecord(part: Partial<PartIndexItem>): PartIndexItem;
export function prepareFaultyNoteRecord(note: Partial<FaultyNote>, fallbackSource?: string): FaultyNote;
export function prepareDonorStockRecord(item: Partial<DonorStockItem>, fallbackSource?: string): DonorStockItem;
export function syncPartIndexToIdb(partIndexDoc: Partial<PartIndexDoc>): Promise<SyncPartsResult>;
export function syncFaultyNotesToIdb(faultyNotesDoc: Partial<FaultyNotesDoc>): Promise<SyncNotesResult>;
export function syncDonorStockToIdb(donorStockDoc: Partial<DonorStockDoc>): Promise<SyncDonorStockResult>;
export function upsertFaultyNote(note: Partial<FaultyNote>): Promise<FaultyNote>;
export function deleteFaultyNote(id: string, options?: DeleteNoteOptions): Promise<DeleteNoteResult>;
export function upsertDonorStockItem(item: Partial<DonorStockItem>): Promise<DonorStockItem>;
export function deleteDonorStockItem(id: string, options?: DeleteNoteOptions): Promise<DeleteNoteResult>;
export function getAllParts(): Promise<PartIndexItem[]>;
export function getAllFaultyNotes(): Promise<FaultyNote[]>;
export function getAllDonorStock(): Promise<DonorStockItem[]>;
export function getPartIndexMeta(): Promise<PartIndexMeta | null>;
export function getFaultyNotesMeta(): Promise<FaultyNotesMeta | null>;
export function searchPartsInIdb(query?: string, options?: SearchPartsOptions): Promise<PartIndexItem[]>;
export function findDonorMatches(
  targetPart: Partial<PartIndexItem>,
  stockItems: DonorStockItem[],
): DonorMatchResult[];
