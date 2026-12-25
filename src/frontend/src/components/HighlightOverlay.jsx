/**
 * Non-interactive highlight overlay rendered above the boardview canvas.
 * Strictly `pointer-events: none` so pan, zoom, and empty-space click-to-clear
 * events pass straight through to the board container underneath.
 */

function toScreen(x, y, viewTransform) {
  const scale = viewTransform?.scale ?? 1;
  const offsetX = viewTransform?.offsetX ?? 0;
  const offsetY = viewTransform?.offsetY ?? 0;
  return {
    sx: x * scale + offsetX,
    sy: y * scale + offsetY,
  };
}

export function HighlightOverlay({
  targetComponent = null,
  secondaryMarkers = [],
  activeLayer = 'TOP',
  activeBoardModel = '',
  viewTransform = { scale: 1, offsetX: 0, offsetY: 0 },
}) {
  const normLayer = String(activeLayer || 'TOP').toUpperCase();
  const normBoard = String(activeBoardModel || '').toUpperCase();

  const showPrimary =
    targetComponent &&
    typeof targetComponent.x === 'number' &&
    typeof targetComponent.y === 'number' &&
    (!targetComponent.boardModel || !normBoard || targetComponent.boardModel.toUpperCase() === normBoard);

  const visibleSecondaries = Array.isArray(secondaryMarkers)
    ? secondaryMarkers.filter(
        m =>
          m &&
          typeof m.x === 'number' &&
          typeof m.y === 'number' &&
          (!m.boardModel || !normBoard || m.boardModel.toUpperCase() === normBoard) &&
          (!showPrimary || m.componentId !== targetComponent.componentId || m.refDes !== targetComponent.refDes),
      )
    : [];

  if (!showPrimary && visibleSecondaries.length === 0) {
    return null;
  }

  return (
    <div
      className="highlight-overlay"
      data-testid="highlight-overlay"
      style={{ pointerEvents: 'none' }}
      aria-hidden="true"
    >
      {visibleSecondaries.map((marker, idx) => {
        const { sx, sy } = toScreen(marker.x, marker.y, viewTransform);
        const otherSide =
          marker.layer && String(marker.layer).toUpperCase() !== normLayer;
        return (
          <div
            key={marker.componentId || `${marker.refDes}-${idx}`}
            className={`highlight-marker highlight-marker-secondary${otherSide ? ' is-other-layer' : ''}`}
            data-testid="highlight-secondary-marker"
            data-refdes={marker.refDes}
            style={{
              left: `${sx}px`,
              top: `${sy}px`,
              pointerEvents: 'none',
            }}
          >
            <span className="highlight-ring-secondary" />
            <span className="highlight-pill highlight-pill-secondary">
              {marker.refDes}
              {otherSide ? ` · ${marker.layer}` : ''}
            </span>
          </div>
        );
      })}

      {showPrimary && (() => {
        const { sx, sy } = toScreen(targetComponent.x, targetComponent.y, viewTransform);
        const otherSide =
          targetComponent.layer && String(targetComponent.layer).toUpperCase() !== normLayer;
        return (
          <div
            className={`highlight-marker highlight-marker-primary${otherSide ? ' is-other-layer' : ''}`}
            data-testid="highlight-primary-marker"
            data-refdes={targetComponent.refDes}
            data-boardmodel={targetComponent.boardModel || ''}
            style={{
              left: `${sx}px`,
              top: `${sy}px`,
              pointerEvents: 'none',
            }}
          >
            <span className="highlight-pulse-ring" />
            <span className="highlight-crosshair-h" />
            <span className="highlight-crosshair-v" />
            <span className="highlight-pill highlight-pill-primary">
              <strong>{targetComponent.refDes}</strong>
              {targetComponent.role ? ` · ${targetComponent.role}` : ''}
              {otherSide ? ` (${targetComponent.layer})` : ''}
            </span>
          </div>
        );
      })()}
    </div>
  );
}

export default HighlightOverlay;
