/**
 * Shop Part Stock & Donor Board Inventory tool inside the Tools sidebar.
 * Persists `LOCAL` stock items in IndexedDB (`tracex_db` v2 `donor_stock`)
 * and cross-checks replacement compatibility & safety status.
 */
import { useMemo, useState } from 'react';
import { IconPlus, IconTrash, IconLock, IconShieldCheck, IconAlertTriangle } from '@tabler/icons-react';
import { useT } from '../../i18n/react';
import { useTraceXDatabases } from '../../hooks/useTraceXDatabases.js';
import { boardStore } from '../../store/board-store';
import type { DonorStockItem } from '../../db/tracexIdb';

export function DonorStockTool() {
  const t = useT();
  const { parts, boards, donorStock, upsertDonorItem, deleteDonorItem, findDonorMatches } = useTraceXDatabases();

  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [targetRef, setTargetRef] = useState('');
  const [pn, setPn] = useState('');
  const [refDes, setRefDes] = useState('');
  const [boardModel, setBoardModel] = useState('820-02020');
  const [category, setCategory] = useState('IC');
  const [pkg, setPkg] = useState('');
  const [condition, setCondition] = useState<DonorStockItem['condition']>('donor_board');
  const [qty, setQty] = useState('1');
  const [location, setLocation] = useState('');

  const filteredStock = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return donorStock;
    return donorStock.filter(item =>
      `${item.partNumber} ${item.refDes} ${item.boardModel} ${item.category} ${item.package} ${item.location} ${item.notes}`
        .toLowerCase()
        .includes(q),
    );
  }, [donorStock, query]);

  const targetPart = useMemo(() => {
    const q = targetRef.trim().toLowerCase();
    if (!q) return null;
    return (
      parts.find(p => p.refDes.toLowerCase() === q) ??
      parts.find(p => (p.partNumber ?? '').toLowerCase() === q) ??
      null
    );
  }, [parts, targetRef]);

  const compatMatches = useMemo(
    () => (targetPart ? findDonorMatches(targetPart, donorStock) : []),
    [targetPart, donorStock, findDonorMatches],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pn.trim() && !refDes.trim()) return;
    await upsertDonorItem({
      partNumber: pn.trim(),
      refDes: refDes.trim().toUpperCase(),
      boardModel: boardModel.trim().toUpperCase(),
      category: category.trim(),
      package: pkg.trim(),
      condition,
      qty: Math.max(0, parseInt(qty, 10) || 1),
      location: location.trim(),
      source: 'LOCAL',
    });
    boardStore.addToast(t('donor.toast.saved', 'Donor/stock item saved (LOCAL).'), 'info');
    setPn('');
    setRefDes('');
    setPkg('');
    setQty('1');
    setLocation('');
    setFormOpen(false);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDonorItem(id);
      boardStore.addToast(t('donor.toast.deleted', 'Stock item removed.'), 'info');
    } catch (err) {
      boardStore.addToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const conditionText = (c: DonorStockItem['condition']) => {
    switch (c) {
      case 'new': return t('donor.cond.new', 'New');
      case 'pulled': return t('donor.cond.pulled', 'Pulled');
      case 'donor_board': return t('donor.cond.donor', 'Donor board');
    }
  };

  return (
    <div className="donor-tool" data-testid="donor-tool">
      <div className="repairlog-card">
        <div className="repairlog-section-head">
          <span>{t('donor.compatTitle', 'Donor Compatibility Check')}</span>
        </div>
        <input
          type="text"
          list="donor-part-list"
          data-testid="donor-target-input"
          placeholder={t('donor.targetPlaceholder', 'Enter refDes or part no (e.g. U3100)')}
          value={targetRef}
          onChange={e => setTargetRef(e.target.value)}
          onKeyDown={e => e.stopPropagation()}
        />
        <datalist id="donor-part-list">
          {parts.map(p => (
            <option key={p.componentId} value={p.refDes}>
              {p.partNumber} ({p.boardModel})
            </option>
          ))}
        </datalist>

        {targetPart && (
          <div className="donor-compat-list" data-testid="donor-compat-list">
            {compatMatches.length === 0 ? (
              <p className="repairlog-muted">{t('donor.noCompat', 'No matching stock or donor parts found.')}</p>
            ) : (
              compatMatches.map(m => (
                <div key={m.item.id} className={`donor-compat-row safety-${m.safetyStatus}`}>
                  <div className="donor-compat-head">
                    <strong translate="no">{m.item.partNumber || m.item.refDes}</strong>
                    <span className="faulty-badge">{m.item.boardModel}</span>
                    <span className="faulty-badge">
                      {m.safetyStatus === 'safe' ? <IconShieldCheck size={11} /> : <IconAlertTriangle size={11} />}
                      {' '}
                      {m.safetyStatus === 'safe'
                        ? t('donor.safety.safe', 'Safe')
                        : m.safetyStatus === 'package_mismatch'
                          ? t('donor.safety.pkgMismatch', 'Package mismatch')
                          : t('donor.safety.verify', 'Verify rating')}
                    </span>
                  </div>
                  <span className="hypo-reason">{m.safetyNote}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <div className="repairlog-actions-row">
        <input
          type="text"
          className="repairlog-select"
          data-testid="donor-search"
          placeholder={t('donor.searchPlaceholder', 'Filter stock or donor boards...')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.stopPropagation()}
        />
        <button
          type="button"
          className="repairlog-btn repairlog-btn-primary"
          data-testid="donor-add-toggle"
          onClick={() => setFormOpen(v => !v)}
        >
          <IconPlus size={14} />
          <span>{t('donor.addBtn', 'Add')}</span>
        </button>
      </div>

      {formOpen && (
        <form className="repairlog-card" data-testid="donor-add-form" onSubmit={e => void handleSave(e)}>
          <div className="repairlog-grid-2">
            <input
              type="text"
              data-testid="donor-pn-input"
              placeholder={t('donor.field.partNumber', 'Part number')}
              value={pn}
              onChange={e => setPn(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <input
              type="text"
              data-testid="donor-refdes-input"
              placeholder={t('donor.field.refDes', 'refDes (e.g. U3100)')}
              value={refDes}
              onChange={e => setRefDes(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
          </div>
          <div className="repairlog-grid-2">
            <input
              type="text"
              list="donor-board-list"
              placeholder={t('hypo.boardModel', 'Board model')}
              value={boardModel}
              onChange={e => setBoardModel(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <datalist id="donor-board-list">
              {boards.map(b => <option key={b.boardId} value={b.boardModel} />)}
            </datalist>
            <input
              type="text"
              placeholder={t('donor.field.category', 'Category (IC / Cap)')}
              value={category}
              onChange={e => setCategory(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
          </div>
          <div className="repairlog-grid-2">
            <input
              type="text"
              placeholder={t('donor.field.package', 'Package (e.g. BGA-96)')}
              value={pkg}
              onChange={e => setPkg(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <select
              value={condition}
              aria-label={t('donor.field.condition', 'Condition')}
              onChange={e => setCondition(e.target.value as DonorStockItem['condition'])}
            >
              <option value="donor_board">{t('donor.cond.donor', 'Donor board')}</option>
              <option value="pulled">{t('donor.cond.pulled', 'Pulled')}</option>
              <option value="new">{t('donor.cond.new', 'New')}</option>
            </select>
          </div>
          <div className="repairlog-grid-2">
            <input
              type="number"
              min={0}
              placeholder={t('donor.field.qty', 'Qty')}
              value={qty}
              onChange={e => setQty(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <input
              type="text"
              placeholder={t('donor.field.location', 'Bin / Donor box')}
              value={location}
              onChange={e => setLocation(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
          </div>
          <button type="submit" className="repairlog-btn repairlog-btn-primary" data-testid="donor-save-btn">
            {t('donor.saveBtn', 'Save LOCAL item')}
          </button>
        </form>
      )}

      <div className="donor-list" data-testid="donor-list">
        {filteredStock.map(item => (
          <div key={item.id} className="donor-row" data-testid={`donor-row-${item.id}`}>
            <div className="donor-row-head">
              <strong translate="no">{item.partNumber || item.refDes}</strong>
              <span className="faulty-badge" translate="no">{item.boardModel}</span>
              <span className={`faulty-badge faulty-badge-source ${item.source === 'LOCAL' ? 'is-local' : 'is-seed'}`}>
                {item.source}
              </span>
              <span className="repairlog-spacer" />
              <span className="donor-qty" translate="no">×{item.qty}</span>
              {item.source === 'LOCAL' ? (
                <button
                  type="button"
                  className="repairlog-icon-btn"
                  aria-label={t('donor.deleteBtn', 'Remove item')}
                  onClick={() => void handleDelete(item.id)}
                >
                  <IconTrash size={12} />
                </button>
              ) : (
                <IconLock size={12} className="faulty-lock-hint" />
              )}
            </div>
            <div className="donor-row-meta">
              <span>{conditionText(item.condition)}</span>
              {item.refDes && <span translate="no">{item.refDes}</span>}
              {item.package && <span translate="no">{item.package}</span>}
              {item.location && <span>{item.location}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
