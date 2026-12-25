/**
 * Pure ESM panic-to-Faulty-Note matcher with strict word-boundary matching
 * (so `U3100` never false-matches `U3100A`, `U31000`, or `PU3100`), board model
 * boosting, keyword fallback when `panicString` is absent, and part-index
 * enrichment.
 */

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeBoardModel(value) {
  if (!value || typeof value !== 'string') return '';
  const m = value.match(/(820-\d{4,5})/i);
  return (m ? m[1] : value).trim().toUpperCase();
}

/**
 * Case-insensitive word-boundary match using negative lookbehind/lookahead
 * over `[A-Za-z0-9_]` so identifiers like `U3100` do not match `U3100A`.
 * Special-cases `ThermalMonit` to also accept `ThermalMonitor` / `thermalmonitord`.
 */
export function hasWordBoundaryMatch(haystack, token) {
  if (!haystack || !token) return false;
  const trimmed = String(token).trim();
  if (!trimmed) return false;
  if (/^ThermalMonit$/i.test(trimmed)) {
    return /(?<![A-Za-z0-9_])ThermalMonit(?:or|ord)?(?![A-Za-z0-9_])/i.test(haystack);
  }
  const escaped = escapeRegex(trimmed);
  const re = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'i');
  return re.test(haystack);
}

function getNotesArray(faultyNotesDoc) {
  if (Array.isArray(faultyNotesDoc)) return faultyNotesDoc;
  if (faultyNotesDoc && Array.isArray(faultyNotesDoc.notes)) return faultyNotesDoc.notes;
  return [];
}

function getPartsArray(partIndexDoc) {
  if (Array.isArray(partIndexDoc)) return partIndexDoc;
  if (partIndexDoc && Array.isArray(partIndexDoc.parts)) return partIndexDoc.parts;
  return [];
}

/**
 * Resolve a suspected component against `partIndexDoc` by `componentId` first,
 * then `boardModel + refDes`, then `refDes`.
 */
export function resolveComponentFromIndex(comp, partIndexDoc, preferredBoardModel = '') {
  const parts = getPartsArray(partIndexDoc);
  const prefBoard = normalizeBoardModel(preferredBoardModel);
  const compBoard = normalizeBoardModel(comp?.boardModel);
  const compRef = String(comp?.refDes ?? '').trim().toUpperCase();

  let indexed = null;
  if (comp?.componentId) {
    indexed = parts.find(p => p.componentId === comp.componentId) ?? null;
  }
  if (!indexed && compRef && (compBoard || prefBoard)) {
    const targetBoard = compBoard || prefBoard;
    indexed =
      parts.find(
        p =>
          normalizeBoardModel(p.boardModel) === targetBoard &&
          String(p.refDes ?? '').trim().toUpperCase() === compRef,
      ) ?? null;
  }
  if (!indexed && compRef) {
    indexed = parts.find(p => String(p.refDes ?? '').trim().toUpperCase() === compRef) ?? null;
  }

  if (!indexed) {
    return {
      ...comp,
      resolved: false,
      boardId: comp?.boardId || (compBoard ? `board-${compBoard}` : 'board-unknown'),
      boardModel: comp?.boardModel || prefBoard || '',
      layer: comp?.layer || 'TOP',
      x: typeof comp?.x === 'number' ? comp.x : 0,
      y: typeof comp?.y === 'number' ? comp.y : 0,
    };
  }

  return {
    ...indexed,
    ...comp,
    componentId: indexed.componentId,
    boardId: comp?.boardId || indexed.boardId,
    boardModel: comp?.boardModel || indexed.boardModel,
    refDes: comp?.refDes || indexed.refDes,
    layer: comp?.layer || indexed.layer || 'TOP',
    x: typeof comp?.x === 'number' ? comp.x : indexed.x,
    y: typeof comp?.y === 'number' ? comp.y : indexed.y,
    description: indexed.description,
    partNumber: indexed.partNumber,
    package: indexed.package,
    nets: indexed.nets,
    resolved: true,
  };
}

/**
 * Score and rank faulty notes against a parsed panic report.
 *
 * Scoring:
 * - Keyword match in panicString/summary/missingSensors: +25 per unique keyword
 * - Fallback keyword match in `panicReport.keywords` (handles empty panicString): +20
 * - Strict word-boundary `refDes` match: +30 per unique refDes
 * - `boardModel` match boost (only applied when >=1 keyword or refDes matches): +20
 */
export function matchFaultyNotes(panicReport, faultyNotesDoc, partIndexDoc = null) {
  if (!panicReport || typeof panicReport !== 'object') return [];
  const notes = getNotesArray(faultyNotesDoc);
  if (notes.length === 0) return [];

  const textParts = [
    typeof panicReport.panicString === 'string' ? panicReport.panicString : '',
    typeof panicReport.panicSummary === 'string' ? panicReport.panicSummary : '',
    ...(Array.isArray(panicReport.missingSensors) ? panicReport.missingSensors : []),
  ];
  const combinedText = textParts.filter(Boolean).join('\n');

  const reportKeywords = Array.isArray(panicReport.keywords)
    ? panicReport.keywords.map(k => String(k).trim()).filter(Boolean)
    : [];
  const reportRefs = Array.isArray(panicReport.refDesMentions)
    ? panicReport.refDesMentions.map(r => String(r).trim().toUpperCase()).filter(Boolean)
    : [];
  const reportBoards = new Set(
    [
      ...(panicReport.boardModel ? [panicReport.boardModel] : []),
      ...(Array.isArray(panicReport.boardModels) ? panicReport.boardModels : []),
    ]
      .map(normalizeBoardModel)
      .filter(Boolean),
  );
  const preferredBoard = panicReport.boardModel || (reportBoards.values().next().value ?? '');

  const results = [];

  for (const note of notes) {
    if (!note || typeof note !== 'object') continue;

    const noteKeywords = Array.isArray(note.panicKeywords) ? note.panicKeywords : [];
    const matchedKeywords = [];
    const matchedKwLower = new Set();

    // 1. Direct word-boundary match in panic text / summary / missingSensors
    for (const kw of noteKeywords) {
      const cleanKw = String(kw ?? '').trim();
      if (!cleanKw) continue;
      const lower = cleanKw.toLowerCase();
      if (matchedKwLower.has(lower)) continue;
      if (combinedText && hasWordBoundaryMatch(combinedText, cleanKw)) {
        matchedKeywords.push(cleanKw);
        matchedKwLower.add(lower);
      }
    }

    // 2. Fallback match against extracted `panicReport.keywords` (works even if panicString is empty)
    const fallbackMatchedKeywords = [];
    for (const kw of noteKeywords) {
      const cleanKw = String(kw ?? '').trim();
      if (!cleanKw) continue;
      const lower = cleanKw.toLowerCase();
      if (matchedKwLower.has(lower)) continue;
      const hit = reportKeywords.some(rk => {
        if (rk.toLowerCase() === lower) return true;
        return hasWordBoundaryMatch(rk, cleanKw) || hasWordBoundaryMatch(cleanKw, rk);
      });
      if (hit) {
        fallbackMatchedKeywords.push(cleanKw);
        matchedKwLower.add(lower);
      }
    }

    // 3. Strict word-boundary refDes match (`U3100` does NOT match `U3100A`)
    const candidateRefSet = new Set();
    for (const r of Array.isArray(note.refDes) ? note.refDes : []) {
      const clean = String(r ?? '').trim();
      if (clean) candidateRefSet.add(clean);
    }
    for (const sc of Array.isArray(note.suspectedComponents) ? note.suspectedComponents : []) {
      const clean = String(sc?.refDes ?? '').trim();
      if (clean) candidateRefSet.add(clean);
    }

    const matchedRefDes = [];
    const matchedRefUpper = new Set();
    for (const ref of candidateRefSet) {
      const upper = ref.toUpperCase();
      if (matchedRefUpper.has(upper)) continue;
      const inText = combinedText ? hasWordBoundaryMatch(combinedText, ref) : false;
      const inMentions = reportRefs.some(mr => mr === upper);
      if (inText || inMentions) {
        matchedRefDes.push(ref);
        matchedRefUpper.add(upper);
      }
    }

    // Skip notes with zero keyword or refDes evidence (prevents board-only false positives)
    if (matchedKeywords.length === 0 && fallbackMatchedKeywords.length === 0 && matchedRefDes.length === 0) {
      continue;
    }

    const noteBoards = (Array.isArray(note.boardModels) ? note.boardModels : [])
      .map(normalizeBoardModel)
      .filter(Boolean);
    const boardModelMatched = noteBoards.some(b => reportBoards.has(b));

    const score =
      matchedKeywords.length * 25 +
      fallbackMatchedKeywords.length * 20 +
      matchedRefDes.length * 30 +
      (boardModelMatched ? 20 : 0);

    const rawComponents = Array.isArray(note.suspectedComponents) ? note.suspectedComponents : [];
    const resolvedComponents = rawComponents
      .map(sc => resolveComponentFromIndex(sc, partIndexDoc, preferredBoard))
      .sort((a, b) => {
        const aRefMatch = matchedRefUpper.has(String(a.refDes ?? '').toUpperCase()) ? 1 : 0;
        const bRefMatch = matchedRefUpper.has(String(b.refDes ?? '').toUpperCase()) ? 1 : 0;
        if (bRefMatch !== aRefMatch) return bRefMatch - aRefMatch;
        const aBoardMatch = reportBoards.has(normalizeBoardModel(a.boardModel)) ? 1 : 0;
        const bBoardMatch = reportBoards.has(normalizeBoardModel(b.boardModel)) ? 1 : 0;
        return bBoardMatch - aBoardMatch;
      });

    results.push({
      note,
      score,
      boardModelMatched,
      matchedKeywords: [...matchedKeywords, ...fallbackMatchedKeywords],
      matchedViaFallback: fallbackMatchedKeywords.length > 0 && matchedKeywords.length === 0,
      matchedRefDes,
      resolvedComponents,
    });
  }

  results.sort((a, b) => b.score - a.score || String(a.note.title ?? '').localeCompare(String(b.note.title ?? '')));
  return results;
}
