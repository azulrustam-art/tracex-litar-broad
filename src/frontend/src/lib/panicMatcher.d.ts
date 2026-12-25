import type { PanicReport } from './parseIpsLog';

export interface SuspectedComponent {
  componentId: string;
  refDes: string;
  boardId: string;
  boardModel: string;
  role: string;
  layer: 'TOP' | 'BOTTOM' | string;
  x: number;
  y: number;
  notes?: string;
}

export interface ResolvedComponent extends SuspectedComponent {
  resolved: boolean;
  description?: string;
  partNumber?: string;
  package?: string;
  nets?: string[];
}

export interface FaultyNote {
  id: string;
  title: string;
  category: string;
  boardModels: string[];
  deviceModels?: string[];
  panicKeywords: string[];
  refDes: string[];
  symptom: string;
  measurementGuide?: string;
  severity?: 'low' | 'medium' | 'high' | 'critical' | string;
  source: 'SEED' | 'LOCAL' | string;
  suspectedComponents: SuspectedComponent[];
  searchBlob?: string;
  updatedAt?: string;
}

export interface FaultyNoteCategory {
  id: string;
  label: string;
  color: string;
}

export interface FaultyNotesDoc {
  version: string;
  updatedAt: string;
  categories: FaultyNoteCategory[];
  notes: FaultyNote[];
}

export interface BoardMeta {
  boardId: string;
  boardModel: string;
  name: string;
  width: number;
  height: number;
}

export interface PartIndexItem {
  componentId: string;
  boardId: string;
  boardModel: string;
  refDes: string;
  partNumber?: string;
  category?: string;
  description?: string;
  package?: string;
  layer: 'TOP' | 'BOTTOM' | string;
  x: number;
  y: number;
  nets?: string[];
  aliases?: string[];
  refDesLower?: string;
  searchBlob?: string;
}

export interface PartIndexDoc {
  version: string;
  updatedAt: string;
  boards: BoardMeta[];
  parts: PartIndexItem[];
}

export interface PanicMatchResult {
  note: FaultyNote;
  score: number;
  boardModelMatched: boolean;
  matchedKeywords: string[];
  matchedViaFallback: boolean;
  matchedRefDes: string[];
  resolvedComponents: ResolvedComponent[];
}

export function hasWordBoundaryMatch(haystack: string, token: string): boolean;
export function resolveComponentFromIndex(
  comp: Partial<SuspectedComponent>,
  partIndexDoc: PartIndexDoc | PartIndexItem[] | null | undefined,
  preferredBoardModel?: string,
): ResolvedComponent;
export function matchFaultyNotes(
  panicReport: Partial<PanicReport> | null | undefined,
  faultyNotesDoc: FaultyNotesDoc | FaultyNote[] | null | undefined,
  partIndexDoc?: PartIndexDoc | PartIndexItem[] | null | undefined,
): PanicMatchResult[];
