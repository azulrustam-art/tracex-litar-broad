import { useDatabank } from '../hooks/useDatabank';
import { useT } from '../i18n/react';
import { msg, type MessageRef } from '../i18n';
import { ensureDatabaseEditorPanel, ensureMicroscopePanel, ensurePanicWorkspacePanel } from '../store/dockview-api';
import { ResistorColorTool } from './tools/ResistorColorTool';
import { SmdResistorTool } from './tools/SmdResistorTool';
import { CapacitorTool } from './tools/CapacitorTool';
import { WorklistsTool } from './tools/WorklistsTool';
import { PartCompareTool } from './tools/PartCompareTool';
import { RepairLogTool } from './tools/RepairLogTool';
import { PlaybooksTool } from './tools/PlaybooksTool';
import { FaultHypothesizerTool } from './tools/FaultHypothesizerTool';
import { PowerRailTreeTool } from './tools/PowerRailTreeTool';
import { DonorStockTool } from './tools/DonorStockTool';
// Which tool is open lives outside this component so the board right-click can
// navigate straight to Part comparison. See `tools/tools-nav.ts`.
import { setActiveTool, useActiveTool, type ToolId } from './tools/tools-nav';

/** Title of each tool: the Tools list entry and the back link above an open tool. */
const TOOL_TITLES: Record<ToolId, MessageRef> = {
  resistor: msg('tools.resistor.title', 'Resistor color-band'),
  smd: msg('tools.smd.title', 'SMD resistor code'),
  capacitor: msg('tools.capacitor.title', 'Capacitor converter'),
  worklists: msg('tools.worklists.title', 'Worklists'),
  partcompare: msg('tools.compare.title', 'Part comparison'),
  repairlog: msg('tools.repairlog.title', 'Repair & Measurement Log'),
  playbooks: msg('tools.playbooks.title', 'Diagnostic Playbooks'),
  hypothesizer: msg('tools.hypothesizer.title', 'Fault Hypothesizer & Rail Simulator'),
  powerrails: msg('tools.powerrails.title', 'Power Rail Tree'),
  donorstock: msg('tools.donorstock.title', 'Donor Boards & Part Stock'),
};

const CALCULATORS: { id: ToolId; hint: MessageRef }[] = [
  // i18n: one-line hint under the calculator's name; "4 / 5 / 6-band" are resistor colour-band counts
  { id: 'resistor', hint: msg('tools.resistor.hint', '4 / 5 / 6-band to ohms') },
  // i18n: "103, 4R7, 01C" are example SMD resistor codes — keep them
  { id: 'smd', hint: msg('tools.smd.hint', '103, 4R7, 01C to ohms') },
  { id: 'capacitor', hint: msg('tools.capacitor.hint', 'convert pF / nF / µF') },
];

export function ToolsPanel() {
  const t = useT();
  const activeTool = useActiveTool();
  const { backendAvailable } = useDatabank();

  if (activeTool) {
    return (
      <div className="tools-panel" data-testid="tools-panel">
        <button
          className="tools-back"
          data-testid="tools-back"
          onClick={() => setActiveTool(null)}
        >
          {/* i18n: back link above an open tool; {tool} is the tool's name */ t('tools.back', '← Tools / {tool}', { tool: t(TOOL_TITLES[activeTool]) })}
        </button>
        <div className="tools-tool-body">
          {activeTool === 'resistor' && <ResistorColorTool />}
          {activeTool === 'smd' && <SmdResistorTool />}
          {activeTool === 'capacitor' && <CapacitorTool />}
          {activeTool === 'worklists' && <WorklistsTool />}
          {activeTool === 'partcompare' && <PartCompareTool />}
          {activeTool === 'repairlog' && <RepairLogTool />}
          {activeTool === 'playbooks' && <PlaybooksTool />}
          {activeTool === 'hypothesizer' && <FaultHypothesizerTool />}
          {activeTool === 'powerrails' && <PowerRailTreeTool />}
          {activeTool === 'donorstock' && <DonorStockTool />}
        </div>
      </div>
    );
  }

  return (
    <div className="tools-panel" data-testid="tools-panel">
      <div className="tools-group-label">{t('tools.group.calculators', 'Calculators')}</div>
      {CALCULATORS.map(c => (
        <button
          key={c.id}
          className="tools-entry"
          data-testid={`tools-entry-${c.id}`}
          onClick={() => setActiveTool(c.id)}
        >
          <span className="tools-entry-text">
            {t(TOOL_TITLES[c.id])}
            <small>{t(c.hint)}</small>
          </span>
        </button>
      ))}

      <div className="tools-group-label">{/* i18n: group heading for the non-calculator tools */ t('tools.group.workbench', 'Workbench')}</div>
      <button
        className="tools-entry"
        data-testid="tools-entry-microscope"
        onClick={ensureMicroscopePanel}
      >
        <span className="tools-entry-text">
          {t('tools.microscope.title', 'Microscope Camera')}
          <small>{t('tools.microscope.hint', 'live USB microscope feed, reticle, and snapshots')}</small>
        </span>
        <span className="tools-entry-status">{/* i18n: status tag beside a tool that opens as its own panel instead of inline */ t('tools.opensPanel', 'opens panel')}</span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-panic"
        onClick={() => ensurePanicWorkspacePanel()}
      >
        <span className="tools-entry-text">
          {t('tools.panic.title', 'Panic Full & Faulty Notes')}
          <small>{t('tools.panic.hint', 'parse .ips panic logs and match shop/seed notes')}</small>
        </span>
        <span className="tools-entry-status">{/* i18n: status tag beside a tool that opens as its own panel instead of inline */ t('tools.opensPanel', 'opens panel')}</span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-partquery"
        onClick={() => ensurePanicWorkspacePanel({ openPartQuery: true })}
      >
        <span className="tools-entry-text">
          {t('tools.partquery.title', 'Part Query')}
          <small>{t('tools.partquery.hint', 'search indexed refDes and jump isolated on board')}</small>
        </span>
        <span className="tools-entry-status">{/* i18n: status tag beside a tool that opens as its own panel instead of inline */ t('tools.opensPanel', 'opens panel')}</span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-hypothesizer"
        onClick={() => setActiveTool('hypothesizer')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.hypothesizer)}
          <small>{t('tools.hypothesizer.hint', 'rank culprit parts & simulate rail cascades offline')}</small>
        </span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-powerrails"
        onClick={() => setActiveTool('powerrails')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.powerrails)}
          <small>{t('tools.powerrails.hint', '5-phase boot rail classifier & net filter')}</small>
        </span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-donorstock"
        onClick={() => setActiveTool('donorstock')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.donorstock)}
          <small>{t('tools.donorstock.hint', 'shop inventory, donor boards & compatibility checks')}</small>
        </span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-repairlog"
        onClick={() => setActiveTool('repairlog')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.repairlog)}
          <small>{t('tools.repairlog.hint', 'cases, diode/voltage readings, photos, and export')}</small>
        </span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-playbooks"
        onClick={() => setActiveTool('playbooks')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.playbooks)}
          <small>{t('tools.playbooks.hint', 'step-by-step bench checks linked to board nets')}</small>
        </span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-partcompare"
        onClick={() => setActiveTool('partcompare')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.partcompare)}
          <small>{t('tools.compare.hint', 'one component\'s pinout across two open boards')}</small>
        </span>
      </button>
      <button
        className="tools-entry"
        data-testid="tools-entry-worklists"
        onClick={() => setActiveTool('worklists')}
      >
        <span className="tools-entry-text">
          {t(TOOL_TITLES.worklists)}
          <small>{t('tools.worklists.hint', 'every worklist stored on this device')}</small>
        </span>
      </button>
      {backendAvailable && (
        <button
          className="tools-entry"
          data-testid="tools-entry-dbeditor"
          onClick={ensureDatabaseEditorPanel}
        >
          <span className="tools-entry-text">{t('tools.dbEditor.title', 'Database Editor')}</span>
          <span className="tools-entry-status">{/* i18n: status tag beside a tool that opens as its own panel instead of inline */ t('tools.opensPanel', 'opens panel')}</span>
        </button>
      )}
      <div className="tools-entry tools-entry-soon" aria-disabled="true">
        <span className="tools-entry-text">{t('tools.wiki.title', 'Wiki')}</span>
        <span className="tools-entry-status">{/* i18n: status tag: this tool is not available yet */ t('tools.soon', 'soon')}</span>
      </div>
    </div>
  );
}
