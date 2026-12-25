import type { FC } from 'react';
import type {
  FaultyNote,
  FaultyNoteCategory,
  PanicMatchResult,
  ResolvedComponent,
  SuspectedComponent,
} from '../lib/panicMatcher';

export interface FaultyNoteCardProps {
  note: FaultyNote;
  matchInfo?: PanicMatchResult | null;
  categories?: FaultyNoteCategory[];
  onLocateOnBoard?: (
    primary: SuspectedComponent | ResolvedComponent,
    secondary: (SuspectedComponent | ResolvedComponent)[],
  ) => void;
  onJumpComponent?: (comp: SuspectedComponent | ResolvedComponent) => void;
  onOpenPartQuery?: (initialQuery: string) => void;
  onDeleteNote?: (note: FaultyNote) => void;
}

export const FaultyNoteCard: FC<FaultyNoteCardProps>;
export default FaultyNoteCard;
