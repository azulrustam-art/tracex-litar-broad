/**
 * Interactive Diagnostic Playbooks tool inside the Tools sidebar.
 *
 * Presents clean-room bench troubleshooting procedures with per-case Pass/Fault
 * step persistence, clickable rail/net chips matched against the active board,
 * and an inline form to log a measurement directly into the Repair Log.
 */
import { useState } from 'react';
import { IconCheck, IconAlertTriangle, IconPlus, IconChevronDown, IconChevronRight, IconAdjustments } from '@tabler/icons-react';
import { useT } from '../../i18n/react';
import { DIAGNOSTIC_PLAYBOOKS, findMatchingNets } from '../../tools/playbooks';
import { useBoardStore } from '../../hooks/useBoardStore';
import { boardStore } from '../../store/board-store';
import { repairLogStore, useRepairLog, type MeasurementVerdict, type PlaybookStepState } from '../../store/repair-log-store';
import { useWorkshopProfile, adaptPlaybookStepTip } from '../../store/workshop-profile-store';
import { showSidebarTab } from '../../components/Sidebar.utils';

export function PlaybooksTool() {
  const t = useT();
  useBoardStore();
  const profile = useWorkshopProfile();
  const snap = useRepairLog();
  const activeCase = snap.activeCaseId
    ? snap.cases.find(c => c.id === snap.activeCaseId) ?? null
    : null;
  const activeTab = boardStore.activeTab;
  const board = activeTab?.board ?? null;

  const [openPlaybookId, setOpenPlaybookId] = useState<string | null>(DIAGNOSTIC_PLAYBOOKS[0]?.id ?? null);
  const [loggingStepKey, setLoggingStepKey] = useState<string | null>(null);
  const [logTarget, setLogTarget] = useState('');
  const [logValue, setLogValue] = useState('');
  const [logVerdict, setLogVerdict] = useState<MeasurementVerdict>('ok');

  const markStep = (playbookId: string, stepId: string, next: PlaybookStepState) => {
    const rCase = repairLogStore.ensureActiveCase(activeTab?.fileName);
    const current = rCase.playbookSteps[playbookId]?.[stepId] ?? null;
    repairLogStore.setPlaybookStep(rCase.id, playbookId, stepId, current === next ? null : next);
  };

  const openLogForm = (playbookId: string, stepId: string, defaultTarget: string) => {
    const key = `${playbookId}:${stepId}`;
    if (loggingStepKey === key) {
      setLoggingStepKey(null);
      return;
    }
    setLoggingStepKey(key);
    setLogTarget(defaultTarget || boardStore.selectedPart?.name || boardStore.selection.highlightedNet || '');
    setLogValue('');
    setLogVerdict('ok');
  };

  const submitStepReading = (
    e: React.FormEvent,
    kind: 'diode' | 'voltage' | 'resistance' | 'current',
    typicalRange: string,
  ) => {
    e.preventDefault();
    if (!logTarget.trim() || !logValue.trim()) return;
    const rCase = repairLogStore.ensureActiveCase(activeTab?.fileName);
    const added = repairLogStore.addMeasurement(rCase.id, {
      target: logTarget,
      kind,
      value: logValue,
      expected: typicalRange,
      verdict: logVerdict,
    });
    if (added) {
      boardStore.addToast(t('playbooks.toast.logged', 'Reading logged to {title}.', { title: rCase.title }), 'info');
      setLoggingStepKey(null);
      setLogValue('');
    }
  };

  const profileSkillText =
    profile.skillLevel === 'apprentice'
      ? t('profile.skill.apprentice', 'Apprentice')
      : profile.skillLevel === 'senior'
        ? t('profile.skill.senior', 'Senior')
        : t('profile.skill.intermediate', 'Intermediate');

  return (
    <div className="playbooks-tool" data-testid="playbooks-tool">
      <div className="playbook-profile-bar" data-testid="playbook-profile-bar">
        <span>
          {t('playbooks.profileBadge', 'Profile: {skill}', { skill: profileSkillText })}
          {!profile.equipment.thermalCamera ? ` · ${t('playbooks.noThermalTag', 'no thermal cam')}` : ''}
        </span>
        <button
          type="button"
          className="repairlog-link-btn"
          onClick={() => showSidebarTab('settings')}
        >
          <IconAdjustments size={12} />
          <span>{t('playbooks.editProfile', 'Settings')}</span>
        </button>
      </div>
      <p className="playbooks-intro">
        {activeCase
          ? t('playbooks.activeCaseHint', 'Progress saves to case: {title}', { title: activeCase.title })
          : t('playbooks.noCaseHint', 'Marking a step or logging a reading automatically creates a local Repair Log case.')}
      </p>

      <div className="playbooks-list">
        {DIAGNOSTIC_PLAYBOOKS.map(pb => {
          const isOpen = openPlaybookId === pb.id;
          const stepStates = activeCase?.playbookSteps[pb.id] ?? {};
          const doneCount = pb.steps.filter(s => stepStates[s.id] === 'pass' || stepStates[s.id] === 'fault').length;

          return (
            <div key={pb.id} className={`playbook-card${isOpen ? ' is-open' : ''}`} data-testid={`playbook-card-${pb.id}`}>
              <button
                type="button"
                className="playbook-card-head"
                onClick={() => setOpenPlaybookId(isOpen ? null : pb.id)}
                aria-expanded={isOpen}
              >
                <span className="playbook-chevron">
                  {isOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                </span>
                <span className="playbook-card-title-wrap">
                  <span className="playbook-card-title">{t(pb.title)}</span>
                  <span className="playbook-card-summary">{t(pb.summary)}</span>
                </span>
                <span className="playbook-count" translate="no">
                  {doneCount}/{pb.steps.length}
                </span>
              </button>

              {isOpen && (
                <div className="playbook-steps">
                  {pb.steps.map((step, idx) => {
                    const st = stepStates[step.id] ?? null;
                    const nets = findMatchingNets(board, step.railKeywords, 5);
                    const stepKey = `${pb.id}:${step.id}`;
                    const formOpen = loggingStepKey === stepKey;
                    const adaptiveTips = adaptPlaybookStepTip(step.id, profile);

                    return (
                      <div key={step.id} className={`playbook-step${st ? ` state-${st}` : ''}`} data-testid={`playbook-step-${step.id}`}>
                        <div className="playbook-step-head">
                          <span className="playbook-step-num" translate="no">{idx + 1}</span>
                          <span className="playbook-step-title">{t(step.title)}</span>
                          <span className="playbook-step-range" translate="no">{step.typicalRange}</span>
                        </div>
                        <p className="playbook-step-desc">{t(step.instruction)}</p>
                        {adaptiveTips.map(tipRef => (
                          <div key={tipRef.key} className="playbook-adaptive-tip" data-testid={`playbook-tip-${step.id}`}>
                            {t(tipRef)}
                          </div>
                        ))}

                        {nets.length > 0 && (
                          <div className="playbook-nets">
                            {nets.map(netName => (
                              <button
                                key={netName}
                                type="button"
                                className="playbook-net-chip"
                                translate="no"
                                onClick={() => boardStore.focusNet(netName, { cause: 'lookup', from: 'Playbook' })}
                              >
                                {netName}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="playbook-step-actions">
                          <button
                            type="button"
                            className={`playbook-action-btn is-pass${st === 'pass' ? ' is-active' : ''}`}
                            data-testid={`playbook-pass-${step.id}`}
                            onClick={() => markStep(pb.id, step.id, 'pass')}
                          >
                            <IconCheck size={13} />
                            <span>{t('playbooks.pass', 'Pass')}</span>
                          </button>
                          <button
                            type="button"
                            className={`playbook-action-btn is-fault${st === 'fault' ? ' is-active' : ''}`}
                            data-testid={`playbook-fault-${step.id}`}
                            onClick={() => markStep(pb.id, step.id, 'fault')}
                          >
                            <IconAlertTriangle size={13} />
                            <span>{t('playbooks.fault', 'Fault')}</span>
                          </button>
                          <span className="playbook-spacer" />
                          <button
                            type="button"
                            className={`playbook-action-btn${formOpen ? ' is-active' : ''}`}
                            data-testid={`playbook-log-toggle-${step.id}`}
                            onClick={() => openLogForm(pb.id, step.id, nets[0] ?? '')}
                          >
                            <IconPlus size={13} />
                            <span>{t('playbooks.logReading', 'Log reading')}</span>
                          </button>
                        </div>

                        {formOpen && (
                          <form
                            className="playbook-log-form"
                            onSubmit={e => submitStepReading(e, step.measurementKind, step.typicalRange)}
                          >
                            <input
                              type="text"
                              data-testid={`playbook-log-target-${step.id}`}
                              placeholder={t('repairlog.placeholder.target', 'Part / Net (e.g. U7800)')}
                              value={logTarget}
                              onChange={e => setLogTarget(e.target.value)}
                              onKeyDown={e => e.stopPropagation()}
                            />
                            <input
                              type="text"
                              data-testid={`playbook-log-value-${step.id}`}
                              placeholder={step.typicalRange}
                              value={logValue}
                              onChange={e => setLogValue(e.target.value)}
                              onKeyDown={e => e.stopPropagation()}
                            />
                            <div className="playbook-log-row">
                              <select
                                value={logVerdict}
                                aria-label={t('repairlog.verdict.label', 'Verdict')}
                                onChange={e => setLogVerdict(e.target.value as MeasurementVerdict)}
                              >
                                <option value="ok">{t('repairlog.verdict.ok', 'OK')}</option>
                                <option value="short">{t('repairlog.verdict.short', 'Short')}</option>
                                <option value="open">{t('repairlog.verdict.open', 'Open')}</option>
                                <option value="abnormal">{t('repairlog.verdict.abnormal', 'Abnormal')}</option>
                                <option value="info">{t('repairlog.verdict.info', 'Info')}</option>
                              </select>
                              <button
                                type="submit"
                                className="repairlog-btn repairlog-btn-primary"
                                data-testid={`playbook-log-save-${step.id}`}
                                disabled={!logTarget.trim() || !logValue.trim()}
                              >
                                {t('playbooks.saveReading', 'Save')}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
