/**
 * Deterministic Fault Hypothesizer & Boot-Phase Rail Cascade Simulator tool
 * inside the Tools sidebar (100% offline, zero LLM calls).
 */
import { useMemo, useState } from 'react';
import { IconPlus, IconX, IconBolt, IconArrowUpRight } from '@tabler/icons-react';
import { useT } from '../../i18n/react';
import { useBoardStore } from '../../hooks/useBoardStore';
import { boardStore } from '../../store/board-store';
import { useTraceXDatabases } from '../../hooks/useTraceXDatabases.js';
import { useRepairLog } from '../../store/repair-log-store';
import { ensurePanicWorkspacePanel } from '../../store/dockview-api';
import {
  buildBoardGraph,
  hypothesizeFaults,
  simulateRailFailure,
  type BenchObservation,
} from '../../tools/fault-hypothesizer';

export function FaultHypothesizerTool() {
  const t = useT();
  useBoardStore();
  const repairSnap = useRepairLog();
  const { parts, boards } = useTraceXDatabases();

  const activeBoard = boardStore.activeTab?.board ?? null;
  const [fallbackBoard, setFallbackBoard] = useState('820-02020');
  const [obsTarget, setObsTarget] = useState('');
  const [obsVerdict, setObsVerdict] = useState<BenchObservation['verdict']>('short');
  const [observations, setObservations] = useState<BenchObservation[]>([]);
  const [simRail, setSimRail] = useState('');

  const graph = useMemo(
    () => buildBoardGraph(activeBoard, parts, fallbackBoard),
    [activeBoard, parts, fallbackBoard],
  );

  const hypotheses = useMemo(
    () => hypothesizeFaults(graph, observations, 10),
    [graph, observations],
  );

  const cascade = useMemo(
    () => (simRail.trim() ? simulateRailFailure(graph, simRail.trim()) : []),
    [graph, simRail],
  );

  const activeCase = repairSnap.activeCaseId
    ? repairSnap.cases.find(c => c.id === repairSnap.activeCaseId) ?? null
    : null;

  const addObservation = (e: React.FormEvent) => {
    e.preventDefault();
    const target = obsTarget.trim().toUpperCase();
    if (!target) return;
    setObservations(prev => [...prev, { target, verdict: obsVerdict }]);
    if (obsVerdict !== 'ok' && !simRail) setSimRail(target);
    setObsTarget('');
  };

  const importFromRepairLog = () => {
    if (!activeCase || activeCase.measurements.length === 0) {
      boardStore.addToast(t('hypo.toast.noCaseMeas', 'No measurements found in the active Repair Log case.'), 'info');
      return;
    }
    const imported: BenchObservation[] = activeCase.measurements
      .filter(m => m.verdict === 'short' || m.verdict === 'open' || m.verdict === 'abnormal' || m.verdict === 'ok')
      .map(m => ({
        target: m.target.trim().toUpperCase(),
        verdict: m.verdict as BenchObservation['verdict'],
        value: m.value,
      }));
    setObservations(imported);
    const firstBad = imported.find(o => o.verdict !== 'ok');
    if (firstBad) setSimRail(firstBad.target);
  };

  const focusRef = (refDes: string) => {
    if (activeBoard) {
      boardStore.focusPart(refDes, { cause: 'lookup', from: 'Hypothesizer' });
      return;
    }
    ensurePanicWorkspacePanel({ openPartQuery: true });
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('tracex-open-part-query', { detail: { query: refDes } }));
    }, 80);
  };

  const verdictLabel = (v: BenchObservation['verdict']) => {
    switch (v) {
      case 'short': return t('repairlog.verdict.short', 'Short');
      case 'open': return t('repairlog.verdict.open', 'Open');
      case 'abnormal': return t('repairlog.verdict.abnormal', 'Abnormal');
      case 'ok': return t('repairlog.verdict.ok', 'OK');
    }
  };

  const availNets = useMemo(() => Array.from(graph.netToParts.keys()).sort().slice(0, 60), [graph]);

  return (
    <div className="hypo-tool" data-testid="hypothesizer-tool">
      <p className="playbooks-intro">
        {activeBoard
          ? t('hypo.source.board', 'Using open boardview ({n} parts). Pure deterministic engine — zero AI tokens.', { n: graph.parts.size })
          : t('hypo.source.index', 'No boardview open — using indexed board model below (100% offline).')}
      </p>

      {!activeBoard && boards.length > 0 && (
        <select
          className="repairlog-select"
          value={fallbackBoard}
          aria-label={t('hypo.boardModel', 'Board model')}
          onChange={e => {
            setFallbackBoard(e.target.value);
            setObservations([]);
            setSimRail('');
          }}
        >
          {boards.map(b => (
            <option key={b.boardId} value={b.boardModel}>
              {b.boardModel} — {b.name}
            </option>
          ))}
        </select>
      )}

      <form className="repairlog-card" onSubmit={addObservation}>
        <div className="repairlog-section-head">
          <span>{t('hypo.observations', 'Observations')} ({observations.length})</span>
          <button
            type="button"
            className="repairlog-link-btn"
            data-testid="hypo-import-log"
            onClick={importFromRepairLog}
          >
            {t('hypo.importLog', 'From Repair Log')}
          </button>
        </div>

        <div className="repairlog-grid-add">
          <input
            type="text"
            list="hypo-net-list"
            data-testid="hypo-target-input"
            placeholder={t('hypo.targetPlaceholder', 'Rail / Net (e.g. PP3V3_G3H)')}
            value={obsTarget}
            onChange={e => setObsTarget(e.target.value)}
            onKeyDown={e => e.stopPropagation()}
          />
          <datalist id="hypo-net-list">
            {availNets.map(n => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <select
            value={obsVerdict}
            data-testid="hypo-verdict-select"
            aria-label={t('repairlog.verdict.label', 'Verdict')}
            onChange={e => setObsVerdict(e.target.value as BenchObservation['verdict'])}
          >
            <option value="short">{t('repairlog.verdict.short', 'Short')}</option>
            <option value="open">{t('repairlog.verdict.open', 'Open')}</option>
            <option value="abnormal">{t('repairlog.verdict.abnormal', 'Abnormal')}</option>
            <option value="ok">{t('repairlog.verdict.ok', 'OK')}</option>
          </select>
          <button
            type="submit"
            className="repairlog-btn repairlog-btn-primary"
            data-testid="hypo-add-btn"
            disabled={!obsTarget.trim()}
          >
            <IconPlus size={14} />
          </button>
        </div>

        {observations.length > 0 && (
          <div className="hypo-obs-chips">
            {observations.map((o, i) => (
              <span key={`${o.target}-${i}`} className={`hypo-obs-chip verdict-${o.verdict}`}>
                <strong translate="no">{o.target}</strong> · {verdictLabel(o.verdict)}
                <button
                  type="button"
                  className="repairlog-icon-btn"
                  aria-label={t('hypo.removeObs', 'Remove observation')}
                  onClick={() => setObservations(prev => prev.filter((_, idx) => idx !== i))}
                >
                  <IconX size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </form>

      <div className="repairlog-card">
        <div className="repairlog-section-head">
          <span>{t('hypo.candidates', 'Ranked Fault Candidates')} ({hypotheses.length})</span>
        </div>
        {hypotheses.length === 0 ? (
          <p className="repairlog-muted">{t('hypo.empty', 'Add a shorted, open, or abnormal rail/net above to compute likely culprit components.')}</p>
        ) : (
          <div className="hypo-list" data-testid="hypo-results">
            {hypotheses.map(h => (
              <div key={h.refDes} className="hypo-row" data-testid={`hypo-row-${h.refDes}`}>
                <div className="hypo-row-head">
                  <button
                    type="button"
                    className="repairlog-target-btn is-clickable"
                    onClick={() => focusRef(h.refDes)}
                    translate="no"
                  >
                    {h.refDes}
                  </button>
                  <span className={`faulty-badge hypo-conf-${h.confidence}`}>{h.score}</span>
                  {h.isIsolationSplitPoint && (
                    <span className="faulty-badge hypo-split">{t('hypo.splitPoint', 'Split Point')}</span>
                  )}
                  <span className="repairlog-spacer" />
                  <button
                    type="button"
                    className="faulty-btn faulty-btn-sm"
                    onClick={() => focusRef(h.refDes)}
                  >
                    <IconArrowUpRight size={12} />
                    <span>{t('hypo.focus', 'Locate')}</span>
                  </button>
                </div>
                <span className="hypo-role">{h.partRole}</span>
                <span className="hypo-reason">{h.reason}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="repairlog-card">
        <div className="repairlog-section-head">
          <span>
            <IconBolt size={12} /> {t('hypo.cascadeTitle', 'Rail Failure Simulator')}
          </span>
        </div>
        <div className="repairlog-grid-add">
          <input
            type="text"
            list="hypo-net-list"
            data-testid="hypo-sim-input"
            placeholder={t('hypo.simPlaceholder', 'Faulted rail (e.g. PPBUS_G3H)')}
            value={simRail}
            onChange={e => setSimRail(e.target.value)}
            onKeyDown={e => e.stopPropagation()}
          />
        </div>
        {cascade.length > 0 && (
          <div className="hypo-cascade-list" data-testid="hypo-cascade-results">
            {cascade.map((step, i) => (
              <div key={`${step.rail}-${i}`} className={`hypo-cascade-row status-${step.status}`}>
                <span className="hypo-phase-tag" translate="no">P{step.phase}</span>
                <strong translate="no">{step.rail}</strong>
                <span className="hypo-cascade-cause">{step.cause}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
