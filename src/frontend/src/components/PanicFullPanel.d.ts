import type { FC } from 'react';
import type {
  BoardMeta,
  FaultyNote,
  FaultyNoteCategory,
  FaultyNotesDoc,
  PartIndexDoc,
  ResolvedComponent,
  SuspectedComponent,
} from '../lib/panicMatcher';
import type { DeleteNoteResult } from '../db/tracexIdb';

export interface PanicFullPanelProps {
  notes?: FaultyNote[];
  categories?: FaultyNoteCategory[];
  boards?: BoardMeta[];
  partIndexDoc?: PartIndexDoc | null;
  faultyNotesDoc?: FaultyNotesDoc | null;
  onLocateOnBoard?: (
    primary: SuspectedComponent | ResolvedComponent,
    secondary: (SuspectedComponent | ResolvedComponent)[],
  ) => void;
  onJumpComponent?: (comp: SuspectedComponent | ResolvedComponent) => void;
  onOpenPartQuery?: (initialQuery: string) => void;
  onUpsertNote?: (note: Partial<FaultyNote>) => Promise<FaultyNote>;
  onDeleteNote?: (id: string) => Promise<DeleteNoteResult>;
}

export const PanicFullPanel: FC<PanicFullPanelProps>;
export default PanicFullPanel;
