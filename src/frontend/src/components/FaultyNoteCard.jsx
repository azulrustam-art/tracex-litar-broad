/**
 * Reusable card for displaying a Faulty Note (either matched from a Panic Full
 * report or browsed in the Faulty Notes library), with strict `isolateBoardview`
 * jump triggers and `SEED` delete protection.
 */
import { IconCrosshair, IconLock, IconSearch, IconTrash, IconArrowUpRight } from '@tabler/icons-react';

export function FaultyNoteCard({
  note,
  matchInfo = null,
  categories = [],
  onLocateOnBoard,
  onJumpComponent,
  onOpenPartQuery,
  onDeleteNote,
}) {
  const category = categories.find(c => c.id === note.category);
  const isLocal = note.source === 'LOCAL';
  const components = Array.isArray(matchInfo?.resolvedComponents)
    ? matchInfo.resolvedComponents
    : Array.isArray(note.suspectedComponents)
      ? note.suspectedComponents
      : [];

  const primaryComponent = components[0] ?? null;

  const handleLocateAll = () => {
    if (!primaryComponent || typeof onLocateOnBoard !== 'function') return;
    const secondary = components.slice(1);
    onLocateOnBoard(primaryComponent, secondary);
  };

  return (
    <article
      className={`faulty-note-card${isLocal ? ' is-local' : ' is-seed'}`}
      data-testid={`faulty-note-card-${note.id}`}
    >
      <div className="faulty-card-head">
        <div className="faulty-card-title-wrap">
          <h4 className="faulty-card-title">{note.title}</h4>
          <div className="faulty-card-badges">
            {category && (
              <span
                className="faulty-badge faulty-badge-cat"
                style={{ borderColor: category.color, color: category.color }}
              >
                {category.label}
              </span>
            )}
            <span className={`faulty-badge faulty-badge-source ${isLocal ? 'is-local' : 'is-seed'}`}>
              {isLocal ? 'LOCAL' : 'SEED'}
            </span>
            {note.severity && (
              <span className={`faulty-badge faulty-badge-sev sev-${note.severity}`}>
                {note.severity.toUpperCase()}
              </span>
            )}
            {typeof matchInfo?.score === 'number' && (
              <span className="faulty-badge faulty-badge-score" data-testid={`faulty-score-${note.id}`}>
                Score {matchInfo.score}
              </span>
            )}
          </div>
        </div>
        {isLocal && typeof onDeleteNote === 'function' ? (
          <button
            type="button"
            className="faulty-icon-btn is-danger"
            data-testid={`faulty-delete-${note.id}`}
            title="Delete LOCAL note"
            aria-label="Delete LOCAL note"
            onClick={() => onDeleteNote(note)}
          >
            <IconTrash size={14} />
          </button>
        ) : (
          <span
            className="faulty-lock-hint"
            title="Protected SEED note — cannot delete without allowSeedDelete: true"
          >
            <IconLock size={13} />
          </span>
        )}
      </div>

      {matchInfo && (
        <div className="faulty-match-row">
          {matchInfo.boardModelMatched && (
            <span className="faulty-chip is-board">Board Match</span>
          )}
          {matchInfo.matchedViaFallback && (
            <span className="faulty-chip is-fallback">Fallback keywords</span>
          )}
          {(matchInfo.matchedKeywords ?? []).map(kw => (
            <span key={kw} className="faulty-chip is-kw" translate="no">
              {kw}
            </span>
          ))}
          {(matchInfo.matchedRefDes ?? []).map(ref => (
            <span key={ref} className="faulty-chip is-ref" translate="no">
              {ref}
            </span>
          ))}
        </div>
      )}

      {note.symptom && <p className="faulty-card-text">{note.symptom}</p>}
      {note.measurementGuide && (
        <p className="faulty-card-guide">
          <strong>Semakan:</strong> {note.measurementGuide}
        </p>
      )}

      {components.length > 0 && (
        <div className="faulty-comp-list">
          {components.map((comp, idx) => (
            <div key={comp.componentId || `${comp.refDes}-${idx}`} className="faulty-comp-row">
              <div className="faulty-comp-info">
                <strong translate="no">{comp.refDes}</strong>
                <span className="faulty-comp-meta" translate="no">
                  {comp.boardModel} · {comp.layer}
                </span>
                {comp.role && <span className="faulty-comp-role">{comp.role}</span>}
              </div>
              <div className="faulty-comp-actions">
                <button
                  type="button"
                  className="faulty-btn faulty-btn-sm"
                  data-testid={`faulty-jump-${comp.refDes}`}
                  onClick={() => onJumpComponent?.(comp)}
                >
                  <IconArrowUpRight size={13} />
                  <span>Jump</span>
                </button>
                <button
                  type="button"
                  className="faulty-btn faulty-btn-sm"
                  data-testid={`faulty-partquery-${comp.refDes}`}
                  onClick={() => onOpenPartQuery?.(comp.refDes)}
                >
                  <IconSearch size={12} />
                  <span>Part Query</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="faulty-card-footer">
        <button
          type="button"
          className="faulty-btn faulty-btn-primary"
          data-testid={`faulty-locate-${note.id}`}
          disabled={!primaryComponent}
          onClick={handleLocateAll}
        >
          <IconCrosshair size={14} />
          <span>Locate on Board</span>
        </button>
        <button
          type="button"
          className="faulty-btn"
          data-testid={`faulty-query-card-${note.id}`}
          onClick={() => onOpenPartQuery?.(primaryComponent?.refDes ?? '')}
        >
          <IconSearch size={13} />
          <span>Part Query</span>
        </button>
      </div>
    </article>
  );
}

export default FaultyNoteCard;
