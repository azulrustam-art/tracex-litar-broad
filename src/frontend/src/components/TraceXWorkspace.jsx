/**
 * Modular TraceX Workspace combining Panic Full, Faulty Notes, Part Query
 * (`SearchModal`), and the isolated `BoardViewerContainer`.
 *
 * STRICT SESSION ISOLATION:
 * Every navigation handler (`Locate on Board`, `Jump`, and `SearchModal` part
 * selection) calls ONLY `viewerRef.current?.jumpTo({ boardId, boardModel,
 * layer, x, y, ..., isolateBoardview: true })`. It never opens or switches
 * schematic/PDF companion tabs.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTraceXDatabases } from '../hooks/useTraceXDatabases.js';
import { PanicFullPanel } from './PanicFullPanel.jsx';
import { BoardViewerContainer } from './BoardViewerContainer.jsx';
import { SearchModal } from './SearchModal.jsx';

export function TraceXWorkspace({ initialPartQueryOpen = false }) {
  const viewerRef = useRef(null);
  const {
    loading,
    error,
    parts,
    boards,
    notes,
    donorStock,
    categories,
    partIndexDoc,
    faultyNotesDoc,
    searchParts,
    upsertNote,
    deleteNote,
  } = useTraceXDatabases();

  const [searchOpen, setSearchOpen] = useState(Boolean(initialPartQueryOpen));
  const [searchInitialQuery, setSearchInitialQuery] = useState('');

  useEffect(() => {
    const onOpenPartQuery = (ev) => {
      const q = typeof ev?.detail?.query === 'string' ? ev.detail.query : '';
      setSearchInitialQuery(q);
      setSearchOpen(true);
    };
    window.addEventListener('tracex-open-part-query', onOpenPartQuery);
    return () => window.removeEventListener('tracex-open-part-query', onOpenPartQuery);
  }, []);

  const handleOpenPartQuery = useCallback((initialQuery = '') => {
    setSearchInitialQuery(typeof initialQuery === 'string' ? initialQuery : '');
    setSearchOpen(true);
  }, []);

  const handleClosePartQuery = useCallback(() => {
    setSearchOpen(false);
    setSearchInitialQuery('');
  }, []);

  const handleLocateOnBoard = useCallback((primary, secondary = []) => {
    if (!primary) return;
    viewerRef.current?.jumpTo({
      boardId: primary.boardId,
      boardModel: primary.boardModel,
      layer: primary.layer,
      x: primary.x,
      y: primary.y,
      refDes: primary.refDes,
      componentId: primary.componentId,
      role: primary.role || '',
      secondaryMarkers: secondary.map(s => ({
        componentId: s.componentId,
        boardId: s.boardId,
        boardModel: s.boardModel,
        refDes: s.refDes,
        role: s.role || '',
        layer: s.layer,
        x: s.x,
        y: s.y,
      })),
      isolateBoardview: true,
    });
  }, []);

  const handleJumpComponent = useCallback((comp) => {
    if (!comp) return;
    viewerRef.current?.jumpTo({
      boardId: comp.boardId,
      boardModel: comp.boardModel,
      layer: comp.layer,
      x: comp.x,
      y: comp.y,
      refDes: comp.refDes,
      componentId: comp.componentId,
      role: comp.role || '',
      secondaryMarkers: [],
      isolateBoardview: true,
    });
  }, []);

  const handleSelectSearchPart = useCallback((part) => {
    if (!part) return;
    viewerRef.current?.jumpTo({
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
  }, []);

  return (
    <div className="tracex-workspace" data-testid="tracex-workspace">
      {loading && parts.length === 0 ? (
        <div className="tracex-workspace-loading">Memuat pangkalan data tracex_db…</div>
      ) : error ? (
        <div className="tracex-workspace-error">Ralat memuat pangkalan data: {error}</div>
      ) : (
        <div className="tracex-workspace-split">
          <div className="tracex-workspace-left">
            <PanicFullPanel
              notes={notes}
              categories={categories}
              boards={boards}
              partIndexDoc={partIndexDoc}
              faultyNotesDoc={faultyNotesDoc}
              onLocateOnBoard={handleLocateOnBoard}
              onJumpComponent={handleJumpComponent}
              onOpenPartQuery={handleOpenPartQuery}
              onUpsertNote={upsertNote}
              onDeleteNote={deleteNote}
            />
          </div>
          <div className="tracex-workspace-right">
            <BoardViewerContainer
              ref={viewerRef}
              boards={boards}
              parts={parts}
            />
          </div>
        </div>
      )}

      <SearchModal
        open={searchOpen}
        initialQuery={searchInitialQuery}
        boards={boards}
        donorStock={donorStock}
        searchParts={searchParts}
        onSelectPart={handleSelectSearchPart}
        onClose={handleClosePartQuery}
      />
    </div>
  );
}

export default TraceXWorkspace;
