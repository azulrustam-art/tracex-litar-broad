/**
 * Pure deterministic fault-hypothesizer and boot-phase rail cascade simulator
 * for TraceX Litar Broad (zero LLM calls, runs 100% offline).
 */
import type { BoardData } from '../parsers';
import type { PartIndexItem } from '../lib/panicMatcher';
import { classifyNet, type BootPhase } from './rail-classifier';

export interface BenchObservation {
  target: string;
  verdict: 'short' | 'open' | 'abnormal' | 'ok';
  value?: string;
}

export type FaultKind = 'short_to_gnd' | 'open_series' | 'regulator_fault' | 'bus_pull_down';

export interface FaultHypothesis {
  refDes: string;
  partRole: string;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  faultKind: FaultKind;
  isIsolationSplitPoint: boolean;
  explainedTargets: string[];
  contradictedTargets: string[];
  reason: string;
  boardModel?: string;
}

export interface RailCascadeStep {
  phase: BootPhase;
  rail: string;
  status: 'root_fault' | 'collapsed' | 'at_risk';
  cause: string;
}

export interface BoardGraphPart {
  refDes: string;
  nets: string[];
  description?: string;
  category?: string;
  boardModel?: string;
}

export interface BoardGraph {
  parts: Map<string, BoardGraphPart>;
  netToParts: Map<string, string[]>;
  boardModel: string;
}

const GROUND_CHECK_RE = /^(?:[ADPS]?GND(?:_|\d|$)|VSS(?:_|\d|$)|GROUND$)/i;
const SERIES_PREFIX_RE = /^(?:FL|FB|PL|PR|PF|L|R|F)(?:\d|_)/i;
const IC_PREFIX_RE = /^(?:PU|U|PMIC|IC)(?:\d|_)/i;
const SWITCH_PREFIX_RE = /^(?:PQ|Q)(?:\d|_)/i;
const CAP_DIODE_PREFIX_RE = /^(?:PC|PD|ZD|DZ|TVS|ESD|C|D)(?:\d|_)/i;

function isGroundNet(name: string): boolean {
  return GROUND_CHECK_RE.test(name.trim());
}

function normalizeToken(value: string): string {
  return String(value ?? '').trim().toUpperCase();
}

function inferRole(part: BoardGraphPart): string {
  if (part.description) return part.description;
  if (part.category) return part.category;
  if (CAP_DIODE_PREFIX_RE.test(part.refDes)) return 'Decoupling / Protection';
  if (SERIES_PREFIX_RE.test(part.refDes)) return 'Series Inductor / Resistor / Fuse';
  if (SWITCH_PREFIX_RE.test(part.refDes)) return 'Power Switch / MOSFET';
  if (IC_PREFIX_RE.test(part.refDes)) return 'IC / Regulator';
  return 'Component';
}

/**
 * Build a lightweight undirected graph of parts ↔ nets from either an open
 * `BoardData` boardview or `part-index.json` fallback records.
 */
export function buildBoardGraph(
  board: BoardData | null,
  fallbackParts: PartIndexItem[] = [],
  fallbackBoardModel = '',
): BoardGraph {
  const parts = new Map<string, BoardGraphPart>();
  const netToPartsSet = new Map<string, Set<string>>();

  const register = (
    refDesRaw: string,
    netsRaw: string[],
    meta?: { description?: string; category?: string; boardModel?: string },
  ) => {
    const refDes = String(refDesRaw ?? '').trim();
    if (!refDes) return;
    const upper = refDes.toUpperCase();
    const existing = parts.get(upper);
    const netSet = new Set<string>(existing?.nets ?? []);
    for (const n of netsRaw) {
      const clean = String(n ?? '').trim();
      if (clean) netSet.add(clean);
    }
    const merged: BoardGraphPart = {
      refDes: existing?.refDes ?? refDes,
      nets: Array.from(netSet),
      description: meta?.description ?? existing?.description,
      category: meta?.category ?? existing?.category,
      boardModel: meta?.boardModel ?? existing?.boardModel,
    };
    parts.set(upper, merged);
    for (const n of merged.nets) {
      const nUpper = normalizeToken(n);
      let bucket = netToPartsSet.get(nUpper);
      if (!bucket) {
        bucket = new Set<string>();
        netToPartsSet.set(nUpper, bucket);
      }
      bucket.add(upper);
    }
  };

  if (board && board.parts.length > 0) {
    for (const p of board.parts) {
      if (p.hidden) continue;
      register(
        p.name,
        p.pins.map(pin => pin.net).filter(Boolean),
        { description: p.meta?.description, category: p.meta?.partType, boardModel: fallbackBoardModel || undefined },
      );
    }
  } else {
    const normModel = normalizeToken(fallbackBoardModel);
    for (const p of fallbackParts) {
      if (normModel && normalizeToken(p.boardModel) !== normModel) continue;
      register(p.refDes, p.nets ?? [], {
        description: p.description,
        category: p.category,
        boardModel: p.boardModel,
      });
    }
  }

  const netToParts = new Map<string, string[]>();
  for (const [nUpper, set] of netToPartsSet.entries()) {
    netToParts.set(nUpper, Array.from(set));
  }

  return { parts, netToParts, boardModel: fallbackBoardModel };
}

function resolveObservationNets(graph: BoardGraph, target: string): string[] {
  const norm = normalizeToken(target);
  if (!norm) return [];
  if (graph.netToParts.has(norm)) return [norm];
  const part = graph.parts.get(norm);
  if (part) {
    return part.nets
      .map(normalizeToken)
      .filter(n => n && !isGroundNet(n));
  }
  // Substring fallback for rail names like "PP3V3" → matching full net names
  const partial: string[] = [];
  for (const netKey of graph.netToParts.keys()) {
    if (!isGroundNet(netKey) && netKey.includes(norm)) {
      partial.push(netKey);
    }
  }
  return partial.slice(0, 6);
}

/**
 * Rank single-part fault hypotheses explaining a set of bench observations
 * (`short`, `open`, `abnormal`, `ok`) purely deterministically.
 */
export function hypothesizeFaults(
  graph: BoardGraph,
  observations: BenchObservation[],
  limit = 10,
): FaultHypothesis[] {
  if (!observations || observations.length === 0 || limit <= 0) return [];

  const badNets = new Map<string, Set<'short' | 'open' | 'abnormal'>>();
  const okNets = new Set<string>();
  const targetByNet = new Map<string, Set<string>>();

  for (const obs of observations) {
    const nets = resolveObservationNets(graph, obs.target);
    for (const net of nets) {
      if (obs.verdict === 'ok') {
        okNets.add(net);
      } else {
        let verdicts = badNets.get(net);
        if (!verdicts) {
          verdicts = new Set();
          badNets.set(net, verdicts);
        }
        verdicts.add(obs.verdict);
        let tset = targetByNet.get(net);
        if (!tset) {
          tset = new Set();
          targetByNet.set(net, tset);
        }
        tset.add(obs.target);
      }
    }
  }

  if (badNets.size === 0) return [];

  const candidates = new Map<
    string,
    {
      part: BoardGraphPart;
      score: number;
      faultKind: FaultKind;
      isIsolationSplitPoint: boolean;
      explained: Set<string>;
      contradicted: Set<string>;
      reasons: string[];
    }
  >();

  const ensureCandidate = (partKey: string) => {
    let c = candidates.get(partKey);
    if (!c) {
      const part = graph.parts.get(partKey)!;
      c = {
        part,
        score: 0,
        faultKind: 'regulator_fault',
        isIsolationSplitPoint: false,
        explained: new Set<string>(),
        contradicted: new Set<string>(),
        reasons: [],
      };
      candidates.set(partKey, c);
    }
    return c;
  };

  for (const [netKey, verdicts] of badNets.entries()) {
    const attached = graph.netToParts.get(netKey) ?? [];
    const netClass = classifyNet(netKey).kind;

    for (const partKey of attached) {
      const part = graph.parts.get(partKey);
      if (!part) continue;
      const nonGndNets = part.nets.map(normalizeToken).filter(n => n && !isGroundNet(n));
      const hasGnd = part.nets.some(isGroundNet);
      const isSeries = SERIES_PREFIX_RE.test(part.refDes) && nonGndNets.length >= 2;
      const isCapOrDiode = CAP_DIODE_PREFIX_RE.test(part.refDes);
      const isSwitch = SWITCH_PREFIX_RE.test(part.refDes);
      const isIc = IC_PREFIX_RE.test(part.refDes);

      const cand = ensureCandidate(partKey);
      let delta = 0;

      if (verdicts.has('short')) {
        if (hasGnd && isCapOrDiode) {
          delta += 42;
          cand.faultKind = 'short_to_gnd';
          cand.reasons.push(`Decoupling/protection part directly between ${netKey} and GND`);
        } else if (hasGnd && isIc) {
          delta += 36;
          cand.faultKind = 'short_to_gnd';
          cand.reasons.push(`IC connected to shorted rail ${netKey} and GND`);
        } else if (hasGnd && isSwitch) {
          delta += 34;
          cand.faultKind = 'short_to_gnd';
          cand.reasons.push(`MOSFET/switch tied to shorted rail ${netKey} and GND`);
        } else if (isSeries) {
          delta += 18;
          cand.isIsolationSplitPoint = true;
          cand.reasons.push(`Series split point on ${netKey} — lift/remove to isolate short side`);
        } else if (hasGnd) {
          delta += 22;
          cand.faultKind = 'short_to_gnd';
          cand.reasons.push(`Bridges ${netKey} to GND`);
        } else {
          delta += 10;
        }
      }

      if (verdicts.has('open') || verdicts.has('abnormal')) {
        if (isIc) {
          delta += 40;
          cand.faultKind = netClass === 'control_bus' ? 'bus_pull_down' : 'regulator_fault';
          cand.reasons.push(`Upstream IC/regulator driving or monitoring ${netKey}`);
        } else if (isSeries) {
          delta += 35;
          cand.faultKind = 'open_series';
          cand.isIsolationSplitPoint = true;
          cand.reasons.push(`Series passive in ${netKey} path — check continuity/value`);
        } else if (isSwitch) {
          delta += 32;
          cand.faultKind = 'regulator_fault';
          cand.reasons.push(`Power switch along ${netKey} path`);
        } else if (isCapOrDiode && netClass === 'control_bus') {
          delta += 26;
          cand.faultKind = 'bus_pull_down';
          cand.reasons.push(`Shunt diode/cap potentially loading control bus ${netKey}`);
        } else {
          delta += 12;
        }
      }

      if (delta > 0) {
        cand.score += delta;
        for (const t of targetByNet.get(netKey) ?? []) cand.explained.add(t);
      }
    }
  }

  // Multi-rail convergence boost + OK-rail contradiction penalty
  for (const cand of candidates.values()) {
    if (cand.explained.size >= 2) {
      cand.score += (cand.explained.size - 1) * 28;
      cand.reasons.unshift(`Shared across ${cand.explained.size} faulted rails/targets`);
    }
    const nonGndNets = cand.part.nets.map(normalizeToken).filter(n => n && !isGroundNet(n));
    for (const n of nonGndNets) {
      if (okNets.has(n) && !badNets.has(n)) {
        cand.contradicted.add(n);
        cand.score -= 18;
      }
    }
    if (cand.contradicted.size > 0) {
      cand.reasons.push(`Connected to healthy rail(s): ${Array.from(cand.contradicted).join(', ')}`);
    }
  }

  const ranked = Array.from(candidates.values())
    .filter(c => c.score > 0)
    .sort((a, b) => b.score - a.score || a.part.refDes.localeCompare(b.part.refDes))
    .slice(0, limit);

  return ranked.map(c => ({
    refDes: c.part.refDes,
    partRole: inferRole(c.part),
    score: Math.round(c.score),
    confidence: c.score >= 55 ? 'high' : c.score >= 32 ? 'medium' : 'low',
    faultKind: c.faultKind,
    isIsolationSplitPoint: c.isIsolationSplitPoint,
    explainedTargets: Array.from(c.explained),
    contradictedTargets: Array.from(c.contradicted),
    reason: Array.from(new Set(c.reasons)).slice(0, 2).join('; '),
    boardModel: c.part.boardModel || graph.boardModel || undefined,
  }));
}

/**
 * Deterministic phase-by-phase cascade simulator: given a faulted rail, walk
 * through shared regulators/switches/inductors into later boot phases.
 */
export function simulateRailFailure(graph: BoardGraph, faultedNet: string): RailCascadeStep[] {
  const rootKey = normalizeToken(faultedNet);
  if (!rootKey || isGroundNet(rootKey)) return [];
  const rootInfo = classifyNet(rootKey);
  const rootPhase: BootPhase = rootInfo.phase ?? 2;

  const steps: RailCascadeStep[] = [
    {
      phase: rootPhase,
      rail: rootKey,
      status: 'root_fault',
      cause: 'Injected / observed fault origin',
    },
  ];

  const visited = new Set<string>([rootKey]);
  const queue: { net: string; phase: BootPhase }[] = [{ net: rootKey, phase: rootPhase }];

  while (queue.length > 0 && steps.length < 18) {
    const current = queue.shift()!;
    const attachedParts = graph.netToParts.get(current.net) ?? [];
    for (const partKey of attachedParts) {
      const part = graph.parts.get(partKey);
      if (!part) continue;
      // Only propagate through active/power coupling components (ICs, MOSFETs, inductors)
      const propagates =
        IC_PREFIX_RE.test(part.refDes) ||
        SWITCH_PREFIX_RE.test(part.refDes) ||
        SERIES_PREFIX_RE.test(part.refDes);
      if (!propagates) continue;

      for (const neighborRaw of part.nets) {
        const neighbor = normalizeToken(neighborRaw);
        if (!neighbor || visited.has(neighbor) || isGroundNet(neighbor)) continue;
        const nClass = classifyNet(neighbor);
        if (nClass.phase === null || nClass.phase < current.phase) continue;

        visited.add(neighbor);
        const isPowerDownstream =
          nClass.kind === 'main_bus' ||
          nClass.kind === 'standby_rail' ||
          nClass.kind === 'secondary_rail';
        steps.push({
          phase: nClass.phase,
          rail: neighbor,
          status: isPowerDownstream && nClass.phase > current.phase ? 'collapsed' : 'at_risk',
          cause: `Via ${part.refDes} from ${current.net}`,
        });
        if (nClass.phase <= 4) {
          queue.push({ net: neighbor, phase: nClass.phase });
        }
      }
    }
  }

  return steps.sort((a, b) => a.phase - b.phase || a.rail.localeCompare(b.rail));
}
