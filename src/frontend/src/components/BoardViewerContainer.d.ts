import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import type { BoardMeta, PartIndexItem } from '../lib/panicMatcher';
import type { OverlayComponentMarker, ViewTransform } from './HighlightOverlay';

export interface JumpToPayload {
  boardId?: string;
  boardModel?: string;
  layer?: 'TOP' | 'BOTTOM' | string;
  x?: number;
  y?: number;
  scale?: number;
  refDes?: string;
  componentId?: string;
  role?: string;
  secondaryMarkers?: OverlayComponentMarker[];
  isolateBoardview: true;
}

export interface BoardViewerState {
  boardModel: string;
  layer: string;
  targetComponent: OverlayComponentMarker | null;
  secondaryMarkers: OverlayComponentMarker[];
  viewTransform: ViewTransform;
  isolateBoardview: true;
}

export interface BoardViewerHandle {
  jumpTo: (payload: JumpToPayload) => void;
  clearHighlight: () => void;
  resetView: () => void;
  getState: () => BoardViewerState;
}

export interface BoardViewerContainerProps {
  boards?: BoardMeta[];
  parts?: PartIndexItem[];
  onLastJumpChange?: (info: {
    boardId: string;
    boardModel: string;
    layer: string;
    x: number;
    y: number;
    refDes: string;
    isolateBoardview: true;
  }) => void;
}

export const BoardViewerContainer: ForwardRefExoticComponent<
  BoardViewerContainerProps & RefAttributes<BoardViewerHandle>
>;
export default BoardViewerContainer;
