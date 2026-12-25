/**
 * Deterministic net classifier and 5-phase boot-sequence Power Rail Tree
 * builder for TraceX Litar Broad (100% offline, zero LLM calls).
 */
import type { BoardData } from '../parsers';
import type { PartIndexItem } from '../lib/panicMatcher';

export type NetClass =
  | 'ground'
  | 'input_power'
  | 'main_bus'
  | 'standby_rail'
  | 'secondary_rail'
  | 'control_bus'
  | 'reset_clock'
  | 'signal';

export type BootPhase = 1 | 2 | 3 | 4 | 5;

export interface ClassifiedNet {
  name: string;
  kind: NetClass;
  phase: BootPhase | null;
  pinCount: number;
  majorParts: string[];
}

export interface PowerRailTreeGroup {
  phase: BootPhase;
  kind: NetClass;
  nets: ClassifiedNet[];
}

const GROUND_RE = /^(?:[ADPS]?GND(?:_|\d|$)|VSS(?:_|\d|$)|GROUND$)/i;
const INPUT_POWER_RE = /(?:^|[_+\-/])(?:VBUS|DCIN|PPDCIN|PP20V|ACIN|CHG_IN|ADAPTER_IN)(?:[_+\-/0-9]|$)/i;
const MAIN_BUS_RE = /(?:^|[_+\-/])(?:PPBUS|VDD_MAIN|VPH_PWR|VBAT|BATT_VCC|VSYS|B\+|SYS_MAIN)(?:[_+\-/0-9]|$)/i;
const STANDBY_RE = /(?:^|[_+\-/])(?:ALW|ALWAYS|AON|RTC|VRTC|S5|G3H|LDO|STBY|STANDBY)(?:[_+\-/0-9]|$)/i;
const SECONDARY_RE = /(?:^|[_+\-/])(?:PP\d+V\d*|VDD|VCC|VCORE|CPU|GPU|SOC|MEM|DRAM|DDR|NAND|BUCK|SMPS|\d+V\d+)(?:[_+\-/0-9]|$)/i;
const CONTROL_BUS_RE = /(?:^|[_+\-/])(?:I2C\d*|SMBUS|SMB|SCL|SDA|SPI\d*|SPMI|UART|I2S|SWI|RFFE|CC1|CC2|MIPI)(?:[_+\-/0-9]|$)/i;
const RESET_CLOCK_RE = /(?:^|[_+\-/])(?:RST|RESET|PGOOD|POK|PWRGD|EN|ENABLE|CLK|XTAL|OSC|HOLD|SYS_OK)(?:[_+\-/0-9]|$)/i;
const MAJOR_PART_RE = /^(?:U|PU|PM|Q|PQ|L|PL|J|CN|CON|FL)/i;

/**
 * Classify a net name into a functional domain and boot-sequence phase (1..5).
 */
export function classifyNet(netName: string): { kind: NetClass; phase: BootPhase | null } {
  const name = String(netName ?? '').trim();
  if (!name) return { kind: 'signal', phase: null };
  if (GROUND_RE.test(name)) return { kind: 'ground', phase: null };
  if (INPUT_POWER_RE.test(name)) return { kind: 'input_power', phase: 1 };
  if (MAIN_BUS_RE.test(name)) return { kind: 'main_bus', phase: 2 };
  if (STANDBY_RE.test(name)) return { kind: 'standby_rail', phase: 3 };
  if (SECONDARY_RE.test(name)) return { kind: 'secondary_rail', phase: 4 };
  if (RESET_CLOCK_RE.test(name)) return { kind: 'reset_clock', phase: 5 };
  if (CONTROL_BUS_RE.test(name)) return { kind: 'control_bus', phase: 5 };
  return { kind: 'signal', phase: null };
}

/**
 * Build a grouped 5-phase Power Rail Tree from the active boardview, or fall
 * back cleanly to `part-index.json` parts when no boardview file is open.
 */
export function buildPowerRailTree(
  board: BoardData | null,
  fallbackParts: PartIndexItem[] = [],
  fallbackBoardModel = '',
): PowerRailTreeGroup[] {
  const netMap = new Map<string, { pinCount: number; parts: Set<string> }>();

  const add = (netName: string, partName?: string) => {
    const clean = String(netName ?? '').trim();
    if (!clean) return;
    let entry = netMap.get(clean);
    if (!entry) {
      entry = { pinCount: 0, parts: new Set<string>() };
      netMap.set(clean, entry);
    }
    entry.pinCount++;
    if (partName && MAJOR_PART_RE.test(partName)) {
      entry.parts.add(partName);
    }
  };

  if (board && board.parts.length > 0) {
    for (const part of board.parts) {
      if (part.hidden) continue;
      for (const pin of part.pins) {
        if (pin.net) add(pin.net, part.name);
      }
    }
  } else {
    const normModel = fallbackBoardModel.trim().toUpperCase();
    for (const part of fallbackParts) {
      if (normModel && String(part.boardModel ?? '').toUpperCase() !== normModel) continue;
      for (const net of part.nets ?? []) {
        add(net, part.refDes);
      }
    }
  }

  const buckets = new Map<BootPhase, ClassifiedNet[]>();
  for (const phase of [1, 2, 3, 4, 5] as BootPhase[]) buckets.set(phase, []);

  for (const [name, info] of netMap.entries()) {
    const { kind, phase } = classifyNet(name);
    if (phase === null) continue;
    buckets.get(phase)!.push({
      name,
      kind,
      phase,
      pinCount: info.pinCount,
      majorParts: Array.from(info.parts).sort().slice(0, 8),
    });
  }

  const defaultKind: Record<BootPhase, NetClass> = {
    1: 'input_power',
    2: 'main_bus',
    3: 'standby_rail',
    4: 'secondary_rail',
    5: 'control_bus',
  };

  return ([1, 2, 3, 4, 5] as BootPhase[])
    .map(phase => {
      const nets = buckets.get(phase)!;
      nets.sort((a, b) => b.pinCount - a.pinCount || a.name.localeCompare(b.name));
      return {
        phase,
        kind: defaultKind[phase],
        nets,
      };
    })
    .filter(g => g.nets.length > 0);
}
