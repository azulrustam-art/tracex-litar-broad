import type { FC } from 'react';
import type { BoardMeta, PartIndexItem } from '../lib/panicMatcher';
import type { DonorStockItem, SearchPartsOptions } from '../db/tracexIdb';

export interface SearchModalProps {
  open: boolean;
  initialQuery?: string;
  boards?: BoardMeta[];
  donorStock?: DonorStockItem[];
  searchParts?: (query?: string, options?: SearchPartsOptions) => Promise<PartIndexItem[]>;
  onSelectPart?: (part: PartIndexItem) => void;
  onClose?: () => void;
}

export const SearchModal: FC<SearchModalProps>;
export default SearchModal;
