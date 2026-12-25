/**
 * Part Query modal backed by IndexedDB precomputed `refDesLower` and
 * `searchBlob`. Closes cleanly with zero leftover state and returns the chosen
 * part for strictly isolated `jumpTo({ ..., isolateBoardview: true })`.
 */
import { useEffect, useRef, useState } from 'react';
import { IconSearch, IconX } from '@tabler/icons-react';

export function SearchModal({
  open = false,
  initialQuery = '',
  boards = [],
  donorStock = [],
  searchParts,
  onSelectPart,
  onClose,
}) {
  const inputRef = useRef(null);
  const [query, setQuery] = useState(initialQuery);
  const [boardFilter, setBoardFilter] = useState('');
  const [results, setResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searching, setSearching] = useState(false);

  // Sync initialQuery whenever the modal opens; reset state completely when closed.
  useEffect(() => {
    if (open) {
      setQuery(initialQuery || '');
      setActiveIndex(0);
      setBoardFilter('');
      const frame = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
    setQuery('');
    setBoardFilter('');
    setResults([]);
    setActiveIndex(0);
    setSearching(false);
    return undefined;
  }, [open, initialQuery]);

  // Run async IndexedDB query whenever modal is open and query/filter changes.
  useEffect(() => {
    if (!open || typeof searchParts !== 'function') return undefined;
    let alive = true;
    setSearching(true);
    Promise.resolve(searchParts(query, { boardModel: boardFilter || undefined, limit: 40 }))
      .then(rows => {
        if (!alive) return;
        setResults(Array.isArray(rows) ? rows : []);
        setActiveIndex(0);
      })
      .catch(() => {
        if (!alive) return;
        setResults([]);
      })
      .finally(() => {
        if (alive) setSearching(false);
      });
    return () => {
      alive = false;
    };
  }, [open, query, boardFilter, searchParts]);

  const handleClose = () => {
    setQuery('');
    setBoardFilter('');
    setResults([]);
    setActiveIndex(0);
    onClose?.();
  };

  const handleSelect = (part) => {
    if (!part) return;
    setQuery('');
    setBoardFilter('');
    setResults([]);
    setActiveIndex(0);
    onSelectPart?.(part);
    onClose?.();
  };

  const handleKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      handleClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => (results.length > 0 ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i => (results.length > 0 ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      handleSelect(results[activeIndex]);
    }
  };

  const stockBadgeFor = (part) => {
    if (!Array.isArray(donorStock) || donorStock.length === 0) return null;
    const pn = String(part.partNumber ?? '').trim().toLowerCase();
    const ref = String(part.refDes ?? '').trim().toLowerCase();
    const hits = donorStock.filter(s =>
      (pn && String(s.partNumber ?? '').trim().toLowerCase() === pn) ||
      (ref && String(s.refDes ?? '').trim().toLowerCase() === ref && String(s.boardModel ?? '').toUpperCase() === String(part.boardModel ?? '').toUpperCase()),
    );
    if (hits.length === 0) return null;
    const totalQty = hits.reduce((sum, h) => sum + (Number(h.qty) || 0), 0);
    const hasDonor = hits.some(h => h.condition === 'donor_board');
    return hasDonor ? `Penderma: ${hits[0].boardModel} (${totalQty})` : `Stok: ${totalQty}`;
  };

  if (!open) return null;

  return (
    <div
      className="part-query-backdrop"
      data-testid="part-query-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Part Query"
      onMouseDown={e => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="part-query-dialog" onKeyDown={handleKeyDown}>
        <div className="part-query-head">
          <div className="part-query-input-wrap">
            <IconSearch size={15} />
            <input
              ref={inputRef}
              type="text"
              className="part-query-input"
              data-testid="part-query-input"
              value={query}
              placeholder="Cari refDes, nombor bahagian, atau net (cth. U3100, PP3V3_G3H)"
              onChange={e => setQuery(e.target.value)}
            />
          </div>
          <select
            className="part-query-board-filter"
            data-testid="part-query-board-filter"
            value={boardFilter}
            aria-label="Filter board model"
            onChange={e => setBoardFilter(e.target.value)}
          >
            <option value="">Semua papan</option>
            {boards.map(b => (
              <option key={b.boardId} value={b.boardModel}>
                {b.boardModel}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="faulty-icon-btn"
            data-testid="part-query-close"
            aria-label="Close Part Query"
            onClick={handleClose}
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="part-query-results" data-testid="part-query-results">
          {searching && results.length === 0 ? (
            <p className="part-query-empty">Mencari dalam indeks...</p>
          ) : results.length === 0 ? (
            <p className="part-query-empty">Tiada komponen ditemui.</p>
          ) : (
            results.map((part, idx) => {
              const badge = stockBadgeFor(part);
              return (
                <button
                  key={part.componentId}
                  type="button"
                  className={`part-query-row${idx === activeIndex ? ' is-active' : ''}`}
                  data-testid={`part-query-row-${part.refDes}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(part)}
                >
                  <span className="part-query-row-main">
                    <strong translate="no">{part.refDes}</strong>
                    <span className="part-query-row-board" translate="no">
                      {part.boardModel} · {part.layer}
                    </span>
                    {part.partNumber && (
                      <span className="part-query-row-pn" translate="no">{part.partNumber}</span>
                    )}
                    {badge && (
                      <span className="part-query-stock-badge" data-testid={`part-query-stock-${part.refDes}`}>
                        {badge}
                      </span>
                    )}
                  </span>
                  <span className="part-query-row-desc">{part.description || part.category || ''}</span>
                </button>
              );
            })
          )}
        </div>

        <div className="part-query-foot">
          <span>↑/↓ Navigasi · Enter Lompat (isolateBoardview: true) · Esc Tutup</span>
          <span>{results.length} hasil</span>
        </div>
      </div>
    </div>
  );
}

export default SearchModal;
