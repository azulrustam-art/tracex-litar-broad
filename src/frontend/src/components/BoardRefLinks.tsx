/**
 * Part and net names in free text — an assistant's answer — as links onto the
 * open board. Models are asked to write `[p:U2]` / `[n:PP3V3_S5]` chips
 * (NoteBody renders those), but most write plain `U2`, **U2** or `U2`; any
 * word that is exactly a part or a net of the open board becomes a link here.
 * A part link selects the part and frames it (turning the board to its side),
 * a net link lights the net and frames its pins; a second click clears it.
 */
import type React from 'react';
import type { BoardData } from '../parsers';
import { boardStore } from '../store/board-store';
import { useT } from '../i18n/react';

interface RefIndex {
  parts: Map<string, number>;      // exact name → index
  partsUpper: Map<string, string>; // upper-case name → exact name
  nets: Set<string>;
}

const indexCache = new WeakMap<BoardData, RefIndex>();

export function boardRefIndex(board: BoardData): RefIndex {
  let ix = indexCache.get(board);
  if (ix) return ix;
  const parts = new Map<string, number>();
  const partsUpper = new Map<string, string>();
  board.parts.forEach((p, i) => {
    if (!p.name || parts.has(p.name)) return;
    parts.set(p.name, i);
    const u = p.name.toUpperCase();
    if (!partsUpper.has(u)) partsUpper.set(u, p.name);
  });
  const nets = new Set<string>();
  for (const n of board.nets.keys()) if (n) nets.add(n);
  ix = { parts, partsUpper, nets };
  indexCache.set(board, ix);
  return ix;
}

/** A net name only links when it looks like one — capitals, digits or an
 *  underscore — so a net called `reset` or `data` does not turn prose into
 *  links. */
const NETLIKE = /[A-Z0-9_]/;

export type BoardRef = { kind: 'part'; name: string } | { kind: 'net'; name: string };

/** What a word refers to on this board, if anything. */
export function resolveRef(word: string, ix: RefIndex): BoardRef | null {
  if (ix.parts.has(word)) return { kind: 'part', name: word };
  if (ix.nets.has(word) && NETLIKE.test(word)) return { kind: 'net', name: word };
  // Refdes written in another case (u2 for U2); only names with a digit, so
  // a part named like a word is never matched loosely.
  if (/\d/.test(word)) {
    const exact = ix.partsUpper.get(word.toUpperCase());
    if (exact) return { kind: 'part', name: exact };
  }
  return null;
}

// A name: letters, digits and the characters nets use (PP3V3_S5, MEM_A<7>,
// +5V, 1V8/AUX). Trailing punctuation (a full stop, a comma) is not part of it.
const WORD = /[A-Za-z0-9_+<>#$][A-Za-z0-9_+\-./<>#$]*/g;

const REFDES_RE = /^(?:TVS|ESD|LED|CON|PQ|PU|PR|PC|PL|PD|PJ|PF|CN|TP|SW|BT|FL|FB|CR|XT|RT|VR|ZD|DZ|IC|RN|RP|[UQRCLDFJYXTK])\d{1,4}[A-Z]?$/;
const REFDES_EXCLUDE_RE = /^(?:I2[CS]|SPI\d*|USB\d*|PD\d+|S[0-5]|M[1-5]|A(?:[1-9]|1\d)|H[1-6]|V[1-5]|LDO\d+|\d+V\d*)$/i;

/**
 * True when `word` matches a typical PCB component reference designator
 * (e.g. `U7800`, `PQ1900`, `C401A`) while filtering common bus, voltage, and
 * hardware-generation tokens (`I2C`, `USB3`, `PD3`, `S5`, `M1`, `LDO3`).
 */
export function isLikelyRefdes(word: string): boolean {
  if (!word || word.includes('_') || word.length < 2 || word.length > 8) return false;
  if (REFDES_EXCLUDE_RE.test(word)) return false;
  return REFDES_RE.test(word);
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

/** Suggest up to `limit` real parts on the board closest to an unverified refdes. */
export function findClosestParts(word: string, ix: RefIndex, limit = 3): string[] {
  if (limit <= 0) return [];
  const target = word.toUpperCase();
  const targetPrefix = target.match(/^[A-Z]+/)?.[0] ?? '';
  const targetNumMatch = target.match(/\d+/);
  const targetNum = targetNumMatch ? parseInt(targetNumMatch[0], 10) : NaN;

  const ranked: { name: string; score: number; numDiff: number }[] = [];
  for (const [upper, exact] of ix.partsUpper.entries()) {
    const prefix = upper.match(/^[A-Z]+/)?.[0] ?? '';
    if (targetPrefix && prefix && prefix[0] !== targetPrefix[0]) continue;
    const dist = editDistance(target, upper);
    const maxDist = Math.max(2, Math.floor(target.length / 2));
    const samePrefix = prefix === targetPrefix;
    if (dist > maxDist && !samePrefix) continue;
    const numMatch = upper.match(/\d+/);
    const num = numMatch ? parseInt(numMatch[0], 10) : NaN;
    const numDiff = !Number.isNaN(targetNum) && !Number.isNaN(num) ? Math.abs(targetNum - num) : 99999;
    const score = (samePrefix ? 0 : 10) + dist * 2;
    ranked.push({ name: exact, score, numDiff });
  }
  ranked.sort((a, b) => a.score - b.score || a.numDiff - b.numDiff || a.name.localeCompare(b.name));
  return ranked.slice(0, limit).map(r => r.name);
}

/**
 * Audit an assistant response against the active board, skipping fenced code
 * blocks. Returns deduplicated verified part/net refs and unverified refdes
 * tokens that look like PCB designators not found on the board.
 */
export function auditBoardRefs(
  text: string,
  board: BoardData | null,
): { verified: string[]; unverified: string[] } {
  if (!board || !text) return { verified: [], unverified: [] };
  const stripped = text.replace(/```[\s\S]*?```/g, ' ');
  const ix = boardRefIndex(board);
  const verifiedSet = new Set<string>();
  const unverifiedSet = new Set<string>();
  WORD.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WORD.exec(stripped)) !== null) {
    let word = m[0];
    let ref = resolveRef(word, ix);
    while (!ref && /[.\-/]$/.test(word)) {
      word = word.slice(0, -1);
      ref = resolveRef(word, ix);
    }
    if (ref) {
      verifiedSet.add(ref.name);
    } else if (isLikelyRefdes(word)) {
      unverifiedSet.add(word);
    }
  }
  return {
    verified: Array.from(verifiedSet),
    unverified: Array.from(unverifiedSet),
  };
}

/** `text` with every part / net name of `board` as a link (and optional amber badges for unverified refdes). */
export function linkBoardRefs(
  text: string,
  board: BoardData | null,
  keyBase = 'r',
  options?: { flagUnverified?: boolean },
): React.ReactNode[] {
  if (!board) return [text];
  const ix = boardRefIndex(board);
  const out: React.ReactNode[] = [];
  let cursor = 0, k = 0;
  WORD.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WORD.exec(text)) !== null) {
    let word = m[0];
    // Try the word as written, then without trailing punctuation ("U2." "PP3V3_S5/").
    let ref = resolveRef(word, ix);
    while (!ref && /[.\-/]$/.test(word)) { word = word.slice(0, -1); ref = resolveRef(word, ix); }
    if (ref) {
      if (m.index > cursor) out.push(text.slice(cursor, m.index));
      out.push(<RefLink key={`${keyBase}${k++}`} r={ref} />);
      cursor = m.index + word.length;
      WORD.lastIndex = cursor;
    } else if (options?.flagUnverified && isLikelyRefdes(word)) {
      if (m.index > cursor) out.push(text.slice(cursor, m.index));
      out.push(<UnverifiedRefBadge key={`${keyBase}${k++}`} word={word} board={board} />);
      cursor = m.index + word.length;
      WORD.lastIndex = cursor;
    }
  }
  if (cursor < text.length) out.push(text.slice(cursor));
  return out;
}

export function UnverifiedRefBadge({
  word,
  board,
  code = false,
}: {
  word: string;
  board: BoardData;
  code?: boolean;
}) {
  const t = useT();
  const ix = boardRefIndex(board);
  const suggestions = findClosestParts(word, ix, 3);
  const title = suggestions.length > 0
    ? t('assistant.ref.unverifiedSuggest', '{name} not found on open board. Closest: {list}', {
        name: word,
        list: suggestions.join(', '),
      })
    : t('assistant.ref.unverified', '{name} was not found on the open board.', { name: word });
  return (
    <span
      className={`asst-ref-unverified${code ? ' asst-ref-code' : ''}`}
      data-testid="asst-ref-unverified"
      data-ref={word}
      translate="no"
      title={title}
    >
      ?{word}
    </span>
  );
}

export function RefLink({ r, code = false }: { r: BoardRef; code?: boolean }) {
  const t = useT();
  // The same paths as the ribbon's Find part / Find net: the view flips to
  // the part's side and frames it, or frames every pin of the net; history
  // records it as a lookup from the assistant.
  const click = () => {
    const nav = { cause: 'lookup' as const, from: 'Assistant' };
    if (r.kind === 'part') boardStore.focusPart(r.name, nav);
    else if (boardStore.selection.highlightedNet === r.name) boardStore.highlightNet(null);
    else boardStore.focusNet(r.name, nav);
  };
  return (
    <button
      type="button"
      className={`asst-ref asst-ref-${r.kind}${code ? ' asst-ref-code' : ''}`}
      data-testid={`asst-ref-${r.kind}`}
      data-ref={r.name}
      translate="no"
      title={r.kind === 'part'
        ? t('sidebar.net.showPartOnBoard', 'Show {name} on the board', { name: r.name })
        : t('sidebar.net.showNetOnBoard', 'Show net {name} on the board', { name: r.name })}
      onClick={click}
    >
      {r.name}
    </button>
  );
}
