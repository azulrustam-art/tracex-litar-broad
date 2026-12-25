import type { FC } from 'react';

export interface OverlayComponentMarker {
  componentId?: string;
  boardId?: string;
  boardModel?: string;
  refDes: string;
  role?: string;
  layer?: 'TOP' | 'BOTTOM' | string;
  x: number;
  y: number;
}

export interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface HighlightOverlayProps {
  targetComponent?: OverlayComponentMarker | null;
  secondaryMarkers?: OverlayComponentMarker[];
  activeLayer?: string;
  activeBoardModel?: string;
  viewTransform?: ViewTransform;
}

export const HighlightOverlay: FC<HighlightOverlayProps>;
export default HighlightOverlay;
