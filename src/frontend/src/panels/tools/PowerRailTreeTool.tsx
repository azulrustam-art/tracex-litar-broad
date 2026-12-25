/**
 * 5-phase Power Rail Tree & Automatic Net Classifier tool inside the Tools
 * sidebar. Reads the open boardview first, or falls back to `part-index.json`.
 */
import { useMemo, useState } from 'react';
import { IconSearch } from '@tabler/icons-react';
import { useT } from '../../i18n/react';
import { useBoardStore } from '../../hooks/useBoardStore';
import { boardStore } from '../../store/board-store';
import { useTraceXDatabases } from '../../hooks/useTraceXDatabases.js';
import { ensurePanicWorkspacePanel } from '../../store/dockview-api';
import { buildPowerRailTree, type BootPhase } from '../../tools/rail-classifier';

export function PowerRailTreeTool() {
  const t = useT();
  useBoardStore();
  const { parts, boards } = useTraceXDatabases();
  const activeBoard = boardStore.activeTab?.board ?? null;
  const [fallbackBoard, setFallbackBoard] = useState('820-02020');
  const [filter, setFilter] = useState('');

  const groups = useMemo(
    () => buildPowerRailTree(activeBoard, parts, fallbackBoard),
    [activeBoard, parts, fallbackBoard],
  );

  const phaseTitle = (phase: BootPhase): string => {
    switch (phase) {
      case 1: return t('powerrails.phase1', 'Phase 1 · Input Power (VBUS / DCIN)');
      case 2: return t('powerrails.phase2', 'Phase 2 · Main System Bus');
      case 3: return t('powerrails.phase3', 'Phase 3 · Always-On / Standby');
      case 4: return t('powerrails.phase4', 'Phase 4 · Secondary Buck / Core');
      case 5: return t('powerrails.phase5', 'Phase 5 · Control Buses, Clocks & Reset');
    }
  };

  const q = filter.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    if (!q) return groups;
    return groups
      .map(g => ({
        ...g,
        nets: g.nets.filter(
          n => n.name.toLowerCase().includes(q) || n.majorParts.some(p => p.toLowerCase().includes(q)),
        ),
      }))
      .filter(g => g.nets.length > 0);
  }, [groups, q]);

  const jumpNet = (netName: string) => {
    if (activeBoard) {
      boardStore.focusNet(netName, { cause: 'lookup', from: 'PowerRailTree' });
      return;
    }
    ensurePanicWorkspacePanel({ openPartQuery: true });
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('tracex-open-part-query', { detail: { query: netName } }));
    }, 80);
  };

  return (
    <div className="powerrails-tool" data-testid="powerrails-tool">
      {!activeBoard && boards.length > 0 && (
        <select
          className="repairlog-select"
          value={fallbackBoard}
          aria-label={t('hypo.boardModel', 'Board model')}
          onChange={e => setFallbackBoard(e.target.value)}
        >
          {boards.map(b => (
            <option key={b.boardId} value={b.boardModel}>
              {b.boardModel} — {b.name}
            </option>
          ))}
        </select>
      )}

      <div className="powerrails-search-wrap">
        <IconSearch size={13} />
        <input
          type="text"
          data-testid="powerrails-search"
          placeholder={t('powerrails.searchPlaceholder', 'Filter rails or ICs (e.g. PP3V3, I2C, U3100)...')}
          value={filter}
          onChange={e => setFilter(e.target.value)}
          onKeyDown={e => e.stopPropagation()}
        />
      </div>

      {filteredGroups.length === 0 ? (
        <p className="repairlog-muted">{t('powerrails.empty', 'No matching rails found.')}</p>
      ) : (
        <div className="powerrails-groups" data-testid="powerrails-groups">
          {filteredGroups.map(g => (
            <div key={g.phase} className="powerrails-group" data-testid={`powerrails-phase-${g.phase}`}>
              <div className="powerrails-group-head">
                <span>{phaseTitle(g.phase)}</span>
                <span className="playbook-count" translate="no">{g.nets.length}</span>
              </div>
              <div className="powerrails-net-list">
                {g.nets.slice(0, 24).map(net => (
                  <button
                    key={net.name}
                    type="button"
                    className="powerrails-net-row"
                    onClick={() => jumpNet(net.name)}
                  >
                    <span className="powerrails-net-name" translate="no">{net.name}</span>
                    <span className="powerrails-net-meta" translate="no">
                      {net.pinCount}p{net.majorParts.length > 0 ? ` · ${net.majorParts.slice(0, 3).join(', ')}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
