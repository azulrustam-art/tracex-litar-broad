/**
 * Pure ESM parser for Apple / mobile `.ips`, `.panic`, `.txt`, and `.log`
 * panic logs (zero DOM / Vite dependencies so it runs identically in Node
 * tests, Vitest, and browser/offline bundles).
 */

const BOARD_MODEL_RE = /\b820-\d{4,5}(?:-[A-Z0-9]{1,2})?\b/gi;
const REFDES_CANDIDATE_RE = /(?<![A-Za-z0-9_])(?:(?:TVS|ESD|LED|CON|PQ|PU|PR|PC|PL|PD|PJ|PF|CN|TP|SW|BT|FL|FB|CR|XT|RT|VR|ZD|DZ|IC|RN|RP|[UQRCLDFJYXTK])\d{1,4}[A-Z]?|U_BBPMU)(?![A-Za-z0-9_])/g;
const REFDES_EXCLUDE_RE = /^(?:I2[CS]\d*|SPI\d*|USB\d*|PD\d+|S[0-5]|M[1-5]|A(?:[1-9]|1\d)|H[1-6]|V[1-5]|LDO\d+|\d+V\d*)$/i;
const MISSING_SENSOR_LINE_RE = /missing\s+sensor(?:\(s\)|s)?\s*[:=]\s*([^\r\n]+)/gi;

/**
 * Subsystem keyword definitions evaluated strictly on word boundaries so short
 * tokens like `mic1`, `AOP`, or `I2C0` never false-match inside prose words.
 */
export const SUBSYSTEM_KEYWORDS = [
  { keyword: 'ThermalMonit', pattern: /(?<![A-Za-z0-9_])ThermalMonit(?:or|ord)?(?![A-Za-z0-9_])/i },
  { keyword: 'Missing sensor', pattern: /(?<![A-Za-z0-9_])Missing\s+sensor(?:\(s\)|s)?(?![A-Za-z0-9_])/i },
  { keyword: 'mic1', pattern: /(?<![A-Za-z0-9_])mic1(?![A-Za-z0-9_])/i },
  { keyword: 'Prs0', pattern: /(?<![A-Za-z0-9_])Prs0(?![A-Za-z0-9_])/i },
  { keyword: 'TG0B', pattern: /(?<![A-Za-z0-9_])TG0B(?![A-Za-z0-9_])/i },
  { keyword: 'TG0V', pattern: /(?<![A-Za-z0-9_])TG0V(?![A-Za-z0-9_])/i },
  { keyword: 'AOP PANIC', pattern: /(?<![A-Za-z0-9_])AOP\s+PANIC(?![A-Za-z0-9_])/i },
  { keyword: 'AOP', pattern: /(?<![A-Za-z0-9_])AOP(?![A-Za-z0-9_])/i },
  { keyword: 'Pearl', pattern: /(?<![A-Za-z0-9_])Pearl(?![A-Za-z0-9_])/i },
  { keyword: 'FaceID', pattern: /(?<![A-Za-z0-9_])Face\s*ID(?![A-Za-z0-9_])/i },
  { keyword: 'I2C0', pattern: /(?<![A-Za-z0-9_])I2C0(?![A-Za-z0-9_])/i },
  { keyword: 'I2C1', pattern: /(?<![A-Za-z0-9_])I2C1(?![A-Za-z0-9_])/i },
  { keyword: 'I2C2', pattern: /(?<![A-Za-z0-9_])I2C2(?![A-Za-z0-9_])/i },
  { keyword: 'I2C', pattern: /(?<![A-Za-z0-9_])I2C(?![A-Za-z0-9_])/i },
  { keyword: 'watchdogd', pattern: /(?<![A-Za-z0-9_])watchdogd(?![A-Za-z0-9_])/i },
  { keyword: 'userspace watchdog', pattern: /(?<![A-Za-z0-9_])userspace\s+watchdog(?![A-Za-z0-9_])/i },
  { keyword: 'backboardd', pattern: /(?<![A-Za-z0-9_])backboardd(?![A-Za-z0-9_])/i },
  { keyword: 'SpringBoard', pattern: /(?<![A-Za-z0-9_])SpringBoard(?![A-Za-z0-9_])/i },
  { keyword: 'ANS2', pattern: /(?<![A-Za-z0-9_])ANS2(?![A-Za-z0-9_])/i },
  { keyword: 'NVMe', pattern: /(?<![A-Za-z0-9_])NVMe(?![A-Za-z0-9_])/i },
  { keyword: 'NAND', pattern: /(?<![A-Za-z0-9_])NAND(?![A-Za-z0-9_])/i },
  { keyword: 'Hydra', pattern: /(?<![A-Za-z0-9_])Hydra(?![A-Za-z0-9_])/i },
  { keyword: 'Tigris', pattern: /(?<![A-Za-z0-9_])Tigris(?![A-Za-z0-9_])/i },
  { keyword: 'CD3217B', pattern: /(?<![A-Za-z0-9_])CD3217B(?![A-Za-z0-9_])/i },
  { keyword: 'CD3217', pattern: /(?<![A-Za-z0-9_])CD3217(?![A-Za-z0-9_])/i },
  { keyword: 'USB-C', pattern: /(?<![A-Za-z0-9_])USB-C(?![A-Za-z0-9_])/i },
  { keyword: 'VBUS', pattern: /(?<![A-Za-z0-9_])VBUS(?![A-Za-z0-9_])/i },
  { keyword: 'PPBUS_G3H', pattern: /(?<![A-Za-z0-9_])PPBUS_G3H(?![A-Za-z0-9_])/i },
  { keyword: 'PP3V3_G3H', pattern: /(?<![A-Za-z0-9_])PP3V3_G3H(?![A-Za-z0-9_])/i },
  { keyword: 'PP20V_USBC_XB_VBUS', pattern: /(?<![A-Za-z0-9_])PP20V_USBC_XB_VBUS(?![A-Za-z0-9_])/i },
  { keyword: 'Baseband', pattern: /(?<![A-Za-z0-9_])Baseband(?![A-Za-z0-9_])/i },
  { keyword: 'CommCenter', pattern: /(?<![A-Za-z0-9_])CommCenter(?![A-Za-z0-9_])/i },
  { keyword: 'PMU_BB', pattern: /(?<![A-Za-z0-9_])PMU_BB(?![A-Za-z0-9_])/i },
  { keyword: 'PMIC', pattern: /(?<![A-Za-z0-9_])PMIC(?![A-Za-z0-9_])/i },
];

function safeJsonParse(str) {
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

function unescapeJsonStringFragment(fragment) {
  try {
    return JSON.parse(`"${fragment}"`);
  } catch {
    return fragment
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
}

function extractFallbackPanicString(text) {
  const m = text.match(/"panicString"\s*:\s*"((?:\\.|[^"\\])*)/);
  if (m && m[1]) {
    return unescapeJsonStringFragment(m[1]);
  }
  return '';
}

function canonicalBoardModel(value) {
  if (!value || typeof value !== 'string') return null;
  const m = value.match(/\b(820-\d{4,5})(?:-[A-Z0-9]{1,2})?\b/i);
  return m ? m[1].toUpperCase() : null;
}

/**
 * Extract unique Apple logic board numbers (e.g. `820-02020`) from text or metadata.
 */
export function extractBoardModels(text) {
  if (!text || typeof text !== 'string') return [];
  const seen = new Set();
  const out = [];
  BOARD_MODEL_RE.lastIndex = 0;
  let m;
  while ((m = BOARD_MODEL_RE.exec(text)) !== null) {
    const raw = m[0].toUpperCase();
    const base = raw.match(/^(820-\d{4,5})/)?.[1] ?? raw;
    if (!seen.has(base)) {
      seen.add(base);
      out.push(base);
    }
  }
  return out;
}

/**
 * Extract unique PCB reference designator mentions (`U3100`, `U3100A`, `J4500`, `U_BBPMU`)
 * while filtering common buses, power states, and rail tokens.
 */
export function extractRefDesMentions(text) {
  if (!text || typeof text !== 'string') return [];
  const seen = new Set();
  const out = [];
  REFDES_CANDIDATE_RE.lastIndex = 0;
  let m;
  while ((m = REFDES_CANDIDATE_RE.exec(text)) !== null) {
    const tok = m[0];
    if (REFDES_EXCLUDE_RE.test(tok)) continue;
    const upper = tok.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      out.push(upper);
    }
  }
  return out;
}

/**
 * Extract subsystem keywords using strict word-boundary matching.
 */
export function extractSubsystemKeywords(text) {
  if (!text || typeof text !== 'string') return [];
  const out = [];
  for (const entry of SUBSYSTEM_KEYWORDS) {
    if (entry.pattern.test(text)) {
      out.push(entry.keyword);
    }
  }
  return out;
}

function extractMissingSensors(text) {
  if (!text || typeof text !== 'string') return [];
  const seen = new Set();
  const out = [];
  MISSING_SENSOR_LINE_RE.lastIndex = 0;
  let m;
  while ((m = MISSING_SENSOR_LINE_RE.exec(text)) !== null) {
    const listText = m[1].replace(/[.;].*$/, '');
    const tokens = listText.split(/[\s,/]+/).map(t => t.trim()).filter(Boolean);
    for (const tok of tokens) {
      if (tok.length > 24) continue;
      if (!seen.has(tok)) {
        seen.add(tok);
        out.push(tok);
      }
    }
  }
  return out;
}

function summarizePanic(panicString) {
  if (!panicString) return '';
  const firstLine = panicString
    .split(/\r?\n/)
    .map(l => l.trim())
    .find(Boolean);
  if (!firstLine) return '';
  return firstLine.length > 180 ? `${firstLine.slice(0, 177)}...` : firstLine;
}

/**
 * Parse a raw `.ips` (NDJSON header + JSON body), malformed JSON (via regex
 * fallback for `panicString`), or plain `.panic`/`.txt`/`.log` text.
 */
export function parseIpsLog(rawText) {
  const input = typeof rawText === 'string' ? rawText : '';
  const trimmed = input.trim();

  if (!trimmed) {
    return {
      format: 'plain',
      header: null,
      bugType: null,
      timestamp: null,
      osVersion: null,
      product: null,
      boardModel: null,
      boardModels: [],
      panicString: '',
      panicSummary: '',
      missingSensors: [],
      keywords: [],
      refDesMentions: [],
      parseWarnings: ['Input log is empty.'],
    };
  }

  let header = null;
  let payload = null;
  let format = 'plain';
  const parseWarnings = [];

  const firstNewline = trimmed.indexOf('\n');
  if (firstNewline > 0 && trimmed.startsWith('{')) {
    const line1 = trimmed.slice(0, firstNewline).trim();
    const rest = trimmed.slice(firstNewline + 1).trim();
    const parsedHeader = safeJsonParse(line1);
    if (parsedHeader && typeof parsedHeader === 'object' && !Array.isArray(parsedHeader)) {
      header = parsedHeader;
      format = 'ips-ndjson';
      if (rest) {
        const parsedRest = safeJsonParse(rest);
        if (parsedRest && typeof parsedRest === 'object') {
          payload = parsedRest;
        } else {
          parseWarnings.push('NDJSON payload could not be parsed as strict JSON; used panicString fallback.');
        }
      }
    }
  }

  if (!header && trimmed.startsWith('{')) {
    const parsedWhole = safeJsonParse(trimmed);
    if (parsedWhole && typeof parsedWhole === 'object' && !Array.isArray(parsedWhole)) {
      payload = parsedWhole;
      header = parsedWhole;
      format = 'json';
    } else {
      format = 'json-fallback';
      parseWarnings.push('Malformed JSON log; extracted fields with fallback scanner.');
    }
  }

  const panicFromPayload =
    (typeof payload?.panicString === 'string' && payload.panicString) ||
    (typeof payload?.panic_string === 'string' && payload.panic_string) ||
    '';

  const fallbackPanic = !panicFromPayload ? extractFallbackPanicString(trimmed) : '';
  const panicString = panicFromPayload || fallbackPanic || trimmed;

  const headerBoardCandidates = [
    header?.boardModel,
    header?.board_id,
    header?.boardId,
    header?.hardwareModel,
    payload?.boardModel,
    payload?.board_id,
    payload?.product,
  ].filter(v => typeof v === 'string');

  const boardModelSet = new Set();
  for (const cand of headerBoardCandidates) {
    const canon = canonicalBoardModel(cand);
    if (canon) boardModelSet.add(canon);
  }
  for (const found of extractBoardModels(panicString)) boardModelSet.add(found);
  for (const found of extractBoardModels(trimmed)) boardModelSet.add(found);

  const boardModels = Array.from(boardModelSet);
  const boardModel = boardModels[0] ?? (canonicalBoardModel(String(header?.boardModel ?? '')) || null);

  const searchText = [panicString, ...headerBoardCandidates].join('\n');
  const missingSensors = extractMissingSensors(searchText);
  const keywordSet = new Set(extractSubsystemKeywords(searchText));
  for (const sensor of missingSensors) {
    for (const kw of extractSubsystemKeywords(sensor)) {
      keywordSet.add(kw);
    }
  }
  const keywords = Array.from(keywordSet);
  const refDesMentions = extractRefDesMentions(panicString);

  return {
    format,
    header,
    bugType: header?.bug_type ?? payload?.bug_type ?? null,
    timestamp: header?.timestamp ?? payload?.timestamp ?? header?.date ?? null,
    osVersion:
      (typeof header?.os_version === 'string' && header.os_version) ||
      (typeof payload?.build === 'string' && payload.build) ||
      (typeof header?.build === 'string' && header.build) ||
      null,
    product:
      (typeof payload?.product === 'string' && payload.product) ||
      (typeof header?.product === 'string' && header.product) ||
      (typeof header?.hardwareModel === 'string' && header.hardwareModel) ||
      null,
    boardModel,
    boardModels,
    panicString,
    panicSummary: summarizePanic(panicString),
    missingSensors,
    keywords,
    refDesMentions,
    parseWarnings,
  };
}

/**
 * Async helper for browser File/Blob objects, `{ name, content }` payloads,
 * or raw strings.
 */
export async function analyzePanicFile(fileOrInput) {
  let fileName = 'manual-paste.log';
  let rawText = '';
  let fileSize = 0;

  if (typeof fileOrInput === 'string') {
    rawText = fileOrInput;
    fileSize = rawText.length;
  } else if (fileOrInput && typeof fileOrInput.text === 'function') {
    fileName = fileOrInput.name || fileName;
    rawText = await fileOrInput.text();
    fileSize = typeof fileOrInput.size === 'number' ? fileOrInput.size : rawText.length;
  } else if (fileOrInput && typeof fileOrInput === 'object') {
    fileName = fileOrInput.name || fileName;
    rawText = typeof fileOrInput.content === 'string' ? fileOrInput.content : '';
    fileSize = rawText.length;
  }

  return {
    fileName,
    fileSize,
    parsedAt: new Date().toISOString(),
    ...parseIpsLog(rawText),
  };
}
