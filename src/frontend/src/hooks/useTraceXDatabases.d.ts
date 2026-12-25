import type {
  BoardMeta,
  FaultyNote,
  FaultyNoteCategory,
  FaultyNotesDoc,
  PartIndexDoc,
  PartIndexItem,
} from '../lib/panicMatcher';
import type {
  DeleteNoteOptions,
  DeleteNoteResult,
  DonorMatchResult,
  DonorStockItem,
  SearchPartsOptions,
} from '../db/tracexIdb';

export interface TraceXDatabasesState {
  loading: boolean;
  ready: boolean;
  error: string | null;
  parts: PartIndexItem[];
  boards: BoardMeta[];
  notes: FaultyNote[];
  donorStock: DonorStockItem[];
  categories: FaultyNoteCategory[];
  partIndexDoc: PartIndexDoc;
  faultyNotesDoc: FaultyNotesDoc;
  searchParts: (query?: string, options?: SearchPartsOptions) => Promise<PartIndexItem[]>;
  findDonorMatches: (targetPart: Partial<PartIndexItem>, stockItems: DonorStockItem[]) => DonorMatchResult[];
  upsertNote: (note: Partial<FaultyNote>) => Promise<FaultyNote>;
  deleteNote: (id: string, options?: DeleteNoteOptions) => Promise<DeleteNoteResult>;
  upsertDonorItem: (item: Partial<DonorStockItem>) => Promise<DonorStockItem>;
  deleteDonorItem: (id: string, options?: DeleteNoteOptions) => Promise<DeleteNoteResult>;
  reload: () => Promise<void>;
}

export function useTraceXDatabases(): TraceXDatabasesState;
