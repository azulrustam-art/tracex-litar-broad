/**
 * Isolated boardview coordinate viewer container with `forwardRef` API.
 *
 * Strictly enforces `isolateBoardview: true`: `jumpTo()` only updates this
 * viewer's displayed board, layer, camera transform, and highlight overlay — it
 * NEVER opens or switches schematic/PDF companion tabs.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { IconLayersLinked, IconMinus, IconPlus, IconFocusCentered, IconX } from '@tabler/icons-react';
import { HighlightOverlay } from './HighlightOverlay.jsx';

const MIN_SCALE = 0.4;
const MAX_SCALE = 6;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export const BoardViewerContainer = forwardRef(function BoardViewerContainer(
  { boards = [], parts = [], onLastJumpChange = null },
  ref,
) {
  const stageRef = useRef(null);
  const dragRef = useRef(null);
  const [stageSize, setStageSize] = useState({ width: 720, height: 480 });

  const defaultBoard = boards[0] ?? {
    boardId: 'board-820-02020',
    boardModel: '820-02020',
    name: 'MacBook Pro 13" M1 Logic Board',
    width: 1000,
    height: 620,
  };

  const [activeBoardModel, setActiveBoardModel] = useState(defaultBoard.boardModel);
  const [activeLayer, setActiveLayer] = useState('TOP');
  const [viewTransform, setViewTransform] = useState({ scale: 0.72, offsetX: 40, offsetY: 36 });
  const [targetComponent, setTargetComponent] = useState(null);
  const [secondaryMarkers, setSecondaryMarkers] = useState([]);
  const [isolatedBadge, setIsolatedBadge] = useState(true);

  const activeBoard = useMemo(() => {
    return (
      boards.find(b => b.boardModel.toUpperCase() === String(activeBoardModel || '').toUpperCase()) ??
      boards[0] ??
      defaultBoard
    );
  }, [boards, activeBoardModel, defaultBoard]);

  const boardParts = useMemo(() => {
    return parts.filter(
      p => String(p.boardModel ?? '').toUpperCase() === String(activeBoard.boardModel ?? '').toUpperCase(),
    );
  }, [parts, activeBoard.boardModel]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitBoard = useCallback((boardMeta) => {
    const b = boardMeta ?? activeBoard;
    const pad = 36;
    const sx = (stageSize.width - pad * 2) / (b.width || 1000);
    const sy = (stageSize.height - pad * 2) / (b.height || 620);
    const scale = clamp(Math.min(sx, sy), MIN_SCALE, 2);
    const offsetX = (stageSize.width - (b.width || 1000) * scale) / 2;
    const offsetY = (stageSize.height - (b.height || 620) * scale) / 2;
    setViewTransform({ scale, offsetX, offsetY });
  }, [activeBoard, stageSize.height, stageSize.width]);

  const didInitialFitRef = useRef(false);
  useEffect(() => {
    if (!didInitialFitRef.current && stageSize.width > 100 && stageSize.height > 100) {
      didInitialFitRef.current = true;
      fitBoard(activeBoard);
    }
  }, [activeBoard, fitBoard, stageSize.height, stageSize.width]);

  const clearHighlight = useCallback(() => {
    setTargetComponent(null);
    setSecondaryMarkers([]);
  }, []);

  const jumpTo = useCallback((payload = {}) => {
    // Strictly preserve isolated boardview navigation — never trigger schematic/PDF opens.
    const isolate = payload.isolateBoardview !== false;
    setIsolatedBadge(isolate);

    const requestedBoard =
      boards.find(
        b =>
          (payload.boardId && b.boardId === payload.boardId) ||
          (payload.boardModel && b.boardModel.toUpperCase() === String(payload.boardModel).toUpperCase()),
      ) ?? activeBoard;

    const nextBoardModel = payload.boardModel || requestedBoard.boardModel;
    const nextLayer = String(payload.layer || 'TOP').toUpperCase() === 'BOTTOM' ? 'BOTTOM' : 'TOP';
    const x = typeof payload.x === 'number' ? payload.x : (requestedBoard.width || 1000) / 2;
    const y = typeof payload.y === 'number' ? payload.y : (requestedBoard.height || 620) / 2;
    const targetScale = clamp(typeof payload.scale === 'number' ? payload.scale : 2.15, MIN_SCALE, MAX_SCALE);

    const rect = stageRef.current?.getBoundingClientRect();
    const viewW = rect?.width || stageSize.width || 720;
    const viewH = rect?.height || stageSize.height || 480;

    setActiveBoardModel(nextBoardModel);
    setActiveLayer(nextLayer);
    setViewTransform({
      scale: targetScale,
      offsetX: viewW / 2 - x * targetScale,
      offsetY: viewH / 2 - y * targetScale,
    });

    const primary = payload.refDes
      ? {
          componentId: payload.componentId || `${nextBoardModel}:${payload.refDes}`,
          boardId: payload.boardId || requestedBoard.boardId,
          boardModel: nextBoardModel,
          refDes: payload.refDes,
          role: payload.role || '',
          layer: nextLayer,
          x,
          y,
        }
      : null;

    const secondaries = Array.isArray(payload.secondaryMarkers) ? payload.secondaryMarkers : [];
    setTargetComponent(primary);
    setSecondaryMarkers(secondaries);

    if (typeof onLastJumpChange === 'function') {
      onLastJumpChange({
        boardId: payload.boardId || requestedBoard.boardId,
        boardModel: nextBoardModel,
        layer: nextLayer,
        x,
        y,
        refDes: payload.refDes || '',
        isolateBoardview: true,
      });
    }
  }, [activeBoard, boards, onLastJumpChange, stageSize.height, stageSize.width]);

  useImperativeHandle(
    ref,
    () => ({
      jumpTo,
      clearHighlight,
      resetView: () => fitBoard(activeBoard),
      getState: () => ({
        boardModel: activeBoard.boardModel,
        layer: activeLayer,
        targetComponent,
        secondaryMarkers,
        viewTransform,
        isolateBoardview: true,
      }),
    }),
    [activeBoard, activeLayer, clearHighlight, fitBoard, jumpTo, secondaryMarkers, targetComponent, viewTransform],
  );

  const zoomAtCenter = (factor) => {
    const viewW = stageSize.width || 720;
    const viewH = stageSize.height || 480;
    setViewTransform(prev => {
      const nextScale = clamp(prev.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        offsetX: viewW / 2 - (viewW / 2 - prev.offsetX) * ratio,
        offsetY: viewH / 2 - (viewH / 2 - prev.offsetY) * ratio,
      };
    });
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const rect = stageRef.current?.getBoundingClientRect();
    const cx = rect ? e.clientX - rect.left : stageSize.width / 2;
    const cy = rect ? e.clientY - rect.top : stageSize.height / 2;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setViewTransform(prev => {
      const nextScale = clamp(prev.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        offsetX: cx - (cx - prev.offsetX) * ratio,
        offsetY: cy - (cy - prev.offsetY) * ratio,
      };
    });
  };

  const handlePointerDown = (e) => {
    if (e.button !== 0) return;
    const hitPart = e.target.closest?.('[data-part-node="true"]');
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: viewTransform.offsetX,
      originY: viewTransform.offsetY,
      moved: false,
      onPart: Boolean(hitPart),
    };
  };

  const handlePointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 4) {
      d.moved = true;
    }
    if (d.moved) {
      setViewTransform(prev => ({
        ...prev,
        offsetX: d.originX + dx,
        offsetY: d.originY + dy,
      }));
    }
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved && !d.onPart) {
      // Empty-space click clears primary and secondary highlight markers cleanly.
      clearHighlight();
    }
  };

  const switchBoard = (model) => {
    setActiveBoardModel(model);
    clearHighlight();
    const meta = boards.find(b => b.boardModel === model);
    if (meta) fitBoard(meta);
  };

  const hasHighlight = Boolean(targetComponent || secondaryMarkers.length > 0);

  return (
    <div className="board-viewer-container" data-testid="board-viewer-container">
      <div className="board-viewer-toolbar">
        <select
          className="board-viewer-select"
          data-testid="board-viewer-model-select"
          value={activeBoard.boardModel}
          aria-label="Board model"
          onChange={e => switchBoard(e.target.value)}
        >
          {boards.map(b => (
            <option key={b.boardId} value={b.boardModel}>
              {b.boardModel} — {b.name}
            </option>
          ))}
        </select>

        <div className="board-viewer-layers" role="group" aria-label="Board layer">
          <button
            type="button"
            className={`board-viewer-btn${activeLayer === 'TOP' ? ' is-active' : ''}`}
            data-testid="board-layer-top"
            onClick={() => setActiveLayer('TOP')}
          >
            TOP
          </button>
          <button
            type="button"
            className={`board-viewer-btn${activeLayer === 'BOTTOM' ? ' is-active' : ''}`}
            data-testid="board-layer-bottom"
            onClick={() => setActiveLayer('BOTTOM')}
          >
            BOTTOM
          </button>
        </div>

        <span className="board-viewer-spacer" />

        {isolatedBadge && (
          <span
            className="board-viewer-isolated-badge"
            data-testid="board-isolated-badge"
            title="isolateBoardview: true — schematic/PDF auto-open disabled"
          >
            <IconLayersLinked size={12} />
            <span>Isolated</span>
          </span>
        )}

        <button
          type="button"
          className="board-viewer-icon-btn"
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => zoomAtCenter(1 / 1.25)}
        >
          <IconMinus size={14} />
        </button>
        <span className="board-viewer-zoom" data-testid="board-viewer-zoom">
          {Math.round(viewTransform.scale * 100)}%
        </span>
        <button
          type="button"
          className="board-viewer-icon-btn"
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => zoomAtCenter(1.25)}
        >
          <IconPlus size={14} />
        </button>
        <button
          type="button"
          className="board-viewer-icon-btn"
          title="Fit board"
          aria-label="Fit board"
          onClick={() => fitBoard(activeBoard)}
        >
          <IconFocusCentered size={14} />
        </button>
        {hasHighlight && (
          <button
            type="button"
            className="board-viewer-btn"
            data-testid="board-clear-highlight"
            onClick={clearHighlight}
          >
            <IconX size={13} />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div
        ref={stageRef}
        className="board-viewer-stage"
        data-testid="board-viewer-stage"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <div
          className="board-viewer-world"
          style={{
            width: `${activeBoard.width}px`,
            height: `${activeBoard.height}px`,
            transform: `translate(${viewTransform.offsetX}px, ${viewTransform.offsetY}px) scale(${viewTransform.scale})`,
            transformOrigin: '0 0',
          }}
        >
          <div className="board-pcb-outline">
            <span className="board-pcb-label" translate="no">
              {activeBoard.boardModel} · {activeLayer}
            </span>
          </div>

          {boardParts.map(part => {
            const onActiveLayer = String(part.layer || 'TOP').toUpperCase() === activeLayer;
            const isTarget =
              targetComponent &&
              targetComponent.refDes === part.refDes &&
              String(targetComponent.boardModel ?? '').toUpperCase() === String(part.boardModel ?? '').toUpperCase();
            return (
              <button
                key={part.componentId}
                type="button"
                data-part-node="true"
                data-testid={`board-part-${part.refDes}`}
                className={`board-part-pad${onActiveLayer ? ' is-current-layer' : ' is-other-layer'}${isTarget ? ' is-selected' : ''}`}
                style={{ left: `${part.x}px`, top: `${part.y}px` }}
                title={`${part.refDes} (${part.layer}) — ${part.description || part.category || ''}`}
                onClick={e => {
                  e.stopPropagation();
                  jumpTo({
                    boardId: part.boardId,
                    boardModel: part.boardModel,
                    layer: part.layer,
                    x: part.x,
                    y: part.y,
                    refDes: part.refDes,
                    componentId: part.componentId,
                    role: part.description || part.category || '',
                    secondaryMarkers: [],
                    isolateBoardview: true,
                  });
                }}
              >
                <span translate="no">{part.refDes}</span>
              </button>
            );
          })}
        </div>

        <HighlightOverlay
          targetComponent={targetComponent}
          secondaryMarkers={secondaryMarkers}
          activeLayer={activeLayer}
          activeBoardModel={activeBoard.boardModel}
          viewTransform={viewTransform}
        />

        {targetComponent && (
          <div className="board-viewer-hud" data-testid="board-viewer-hud">
            <strong translate="no">{targetComponent.refDes}</strong>
            <span>{activeBoard.boardModel}</span>
            <span>{activeLayer}</span>
            <span translate="no">
              ({Math.round(targetComponent.x)}, {Math.round(targetComponent.y)})
            </span>
          </div>
        )}
      </div>
    </div>
  );
});

export default BoardViewerContainer;
