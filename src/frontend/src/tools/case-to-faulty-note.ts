/**
 * Promote a completed/diagnosed Repair Case into a local Faulty Note (`source: 'LOCAL'`)
 * so real bench discoveries immediately feed into `tracex_db` and Panic Full matching.
 */
import type { RepairCase } from '../store/repair-log-store';
import type { FaultyNote, PartIndexDoc, SuspectedComponent } from '../lib/panicMatcher';
import { resolveComponentFromIndex } from '../lib/panicMatcher.js';

const BOARD_MODEL_RE = /\b(820-\d{4,5})(?:-[A-Z0-9]{1,2})?\b/i;

function extractBoardModels(c: RepairCase): string[] {
  const models = new Set<string>();
  for (const raw of [c.boardName, c.deviceModel, c.title, c.notes, c.symptom]) {
    if (!raw) continue;
    const m = BOARD_MODEL_RE.exec(raw);
    if (m) models.add(m[1].toUpperCase());
  }
  if (models.size === 0 && c.boardName.trim()) {
    models.add(c.boardName.replace(/\.[^.]+$/, '').trim().toUpperCase());
  }
  return Array.from(models);
}

function inferCategory(c: RepairCase): string {
  const text = `${c.title} ${c.symptom} ${c.notes}`.toLowerCase();
  if (/therm|sensor|mic1|prs0|heat|hot/.test(text)) return 'thermal';
  if (/i2c|usb|cc1|cc2|cd3217|pd/.test(text)) return 'i2c';
  if (/nand|nvme|ans2|storage|ssd/.test(text)) return 'storage';
  if (/aop|baseband|rf|faceid|pearl|commcenter/.test(text)) return 'soc';
  return 'power';
}

function extractKeywords(c: RepairCase): string[] {
  const kws = new Set<string>();
  const text = `${c.symptom} ${c.title} ${c.notes}`;
  const tokens = text.match(/[A-Za-z][A-Za-z0-9_+-]{2,20}/g) ?? [];
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'case', 'repair',
    'tiada', 'yang', 'dan', 'pada', 'kes', 'untuk', 'tidak', 'selepas', 'sebelum',
  ]);
  for (const tok of tokens) {
    if (stop.has(tok.toLowerCase())) continue;
    if (/^[A-Z0-9_+-]{3,}$/.test(tok) || /thermal|panic|short|charge|power|boot|liquid|watchdog|hydra|pmic|nand|i2c|vbus|ppbus|vdd/i.test(tok)) {
      kws.add(tok);
    }
    if (kws.size >= 8) break;
  }
  for (const m of c.measurements) {
    if (kws.size >= 12) break;
    if (m.target.trim()) kws.add(m.target.trim());
  }
  return Array.from(kws);
}

/**
 * Convert a `RepairCase` into a portable `LOCAL` Faulty Note enriched against `partIndexDoc`.
 */
export function convertRepairCaseToFaultyNote(
  c: RepairCase,
  partIndexDoc: PartIndexDoc | null = null,
): Partial<FaultyNote> {
  const boardModels = extractBoardModels(c);
  const primaryBoard = boardModels[0] ?? '';

  const refDesSet = new Set<string>();
  const suspected: SuspectedComponent[] = [];
  for (const m of c.measurements) {
    const target = m.target.trim().toUpperCase();
    if (!target || refDesSet.has(target)) continue;
    // Skip pure power rails as refDes if they clearly contain underscores and no leading designator
    if (/^(?:PP|VDD|VPH|VBAT|VBUS|GND|I2C|SCL|SDA)/.test(target)) continue;
    refDesSet.add(target);
    const resolved = resolveComponentFromIndex(
      {
        refDes: target,
        boardModel: primaryBoard,
        role: `${m.kind} (${m.value}) — ${m.verdict}`,
      },
      partIndexDoc,
      primaryBoard,
    );
    suspected.push({
      componentId: resolved.componentId || `${primaryBoard || 'BOARD'}:${target}`,
      refDes: target,
      boardId: resolved.boardId || (primaryBoard ? `board-${primaryBoard}` : 'board-local'),
      boardModel: resolved.boardModel || primaryBoard || 'LOCAL',
      role: `${m.kind}: ${m.value} (${m.verdict})`,
      layer: resolved.layer || 'TOP',
      x: resolved.resolved && typeof resolved.x === 'number' ? resolved.x : 240 + suspected.length * 70,
      y: resolved.resolved && typeof resolved.y === 'number' ? resolved.y : 220,
      notes: m.note ?? c.notes.trim(),
    });
  }

  const measLines = c.measurements
    .slice(0, 6)
    .map(m => `${m.target} [${m.kind}] = ${m.value} (${m.verdict})`);
  const measurementGuide = [
    ...measLines,
    c.notes.trim() ? `Notes: ${c.notes.trim()}` : '',
  ].filter(Boolean).join(' · ');

  const safeSlug = c.id.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32);

  return {
    id: `fn-local-case-${safeSlug}`,
    title: c.title.trim() || `Bench Case ${c.jobRef || c.boardName || ''}`.trim(),
    category: inferCategory(c),
    boardModels,
    deviceModels: c.deviceModel.trim() ? [c.deviceModel.trim()] : [],
    panicKeywords: extractKeywords(c),
    refDes: Array.from(refDesSet),
    symptom: c.symptom.trim() || `Logged from Repair Log (${c.status}).`,
    measurementGuide: measurementGuide || 'Refer to saved Repair Log readings.',
    severity: c.measurements.some(m => m.verdict === 'short' || m.verdict === 'open') ? 'high' : 'medium',
    source: 'LOCAL',
    suspectedComponents: suspected,
  };
}
