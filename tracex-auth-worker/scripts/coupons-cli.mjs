#!/usr/bin/env node
/**
 * TraceX Litar Broad — Bulk Coupon Management CLI (Node.js ESM + Wrangler D1)
 *
 * Subcommands:
 *   generate  Generate unique activation coupons, verify uniqueness in D1,
 *             insert as status='ACTIVE', and export the new batch to CSV.
 *   export    Export active coupons (with active device counts & user email)
 *             from D1 to CSV. Supports --unredeemed.
 *
 * Both subcommands default to `--remote` and accept `--local` for local D1.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORKER_ROOT = resolve(SCRIPT_DIR, '..');

// 32 unambiguous uppercase alphanumeric characters (no I, O, 0, 1) -> zero modulo bias with `& 31`.
const COUPON_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_DB_NAME = 'tracex_auth_db';
const DEFAULT_PREFIX = 'TX-PRO';
const DEFAULT_TIER = 'PRO';
const DEFAULT_MAX_DEVICES = 2;
const INSERT_CHUNK_SIZE = 50;

export const GENERATE_CSV_HEADERS = [
  'code',
  'tier',
  'max_devices',
  'status',
  'expires_at',
  'note',
  'created_at',
];

export const EXPORT_CSV_HEADERS = [
  'code',
  'tier',
  'max_devices',
  'active_devices',
  'status',
  'expires_at',
  'redeemed_by_email',
  'redeemed_at',
  'note',
];

/**
 * Safely escape a SQL literal string for SQLite/D1.
 * Strips NUL bytes and doubles single quotes; empty/null becomes SQL `NULL`.
 */
export function sqlString(value) {
  if (value === null || value === undefined || value === '') {
    return 'NULL';
  }
  const clean = String(value).replace(/\0/g, '').replace(/'/g, "''");
  return `'${clean}'`;
}

/**
 * Validate and format an integer SQL literal.
 */
export function sqlInt(value) {
  const n = Number(value);
  if (!Number.isInteger(n)) {
    throw new Error(`Invalid integer SQL value: ${String(value)}`);
  }
  return String(n);
}

/**
 * RFC 4180 CSV cell escaping.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serialize rows (array of objects keyed by `headers`) into RFC 4180 CSV.
 */
export function rowsToCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map(h => escapeCsvCell(row?.[h])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Sanitize coupon prefix and generate `<PREFIX>-XXXX-XXXX`.
 */
export function generateCouponCode(prefix = DEFAULT_PREFIX) {
  const cleanPrefix =
    String(prefix ?? DEFAULT_PREFIX)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .replace(/^-+|-+$/g, '')
      .slice(0, 16) || DEFAULT_PREFIX;

  const bytes = randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += COUPON_ALPHABET[bytes[i] & 31];
  }
  return `${cleanPrefix}-${suffix.slice(0, 4)}-${suffix.slice(4, 8)}`;
}

export function hashCouponCode(code) {
  return createHash('sha256')
    .update(String(code ?? '').trim().toUpperCase())
    .digest('hex');
}

export function maskCouponCode(code) {
  const normalized = String(code ?? '').trim().toUpperCase();
  const parts = normalized.split('-').filter(Boolean);
  if (parts.length <= 1) return `••••-${normalized.slice(-4)}`;
  const last = parts[parts.length - 1];
  const masked = parts.slice(0, -1).map((seg, idx) => {
    if (idx === 0) return seg;
    if (idx === 1 && parts.length >= 4 && seg.length <= 5) return seg;
    return '••••';
  });
  return [...masked, last].join('-');
}

/**
 * Build SQL query for exporting active coupons joined with `users` and active device count.
 * Uses masked `code_preview` when present so plaintext codes are never expected in D1.
 */
export function buildExportQuery({ unredeemed = false } = {}) {
  const where = ["c.status = 'ACTIVE'"];
  if (unredeemed) {
    where.push('c.redeemed_by_user_id IS NULL');
  }
  return [
    'SELECT',
    '  COALESCE(c.code_preview, c.code) AS code,',
    '  c.tier,',
    '  c.max_devices,',
    '  (SELECT COUNT(*) FROM device_activations d WHERE d.coupon_id = c.id AND d.is_active = 1 AND d.revoked_at IS NULL) AS active_devices,',
    '  c.status,',
    '  c.expires_at,',
    '  u.email AS redeemed_by_email,',
    '  c.redeemed_at,',
    '  c.notes AS note',
    'FROM activation_coupons c',
    'LEFT JOIN users u ON u.id = c.redeemed_by_user_id',
    `WHERE ${where.join(' AND ')}`,
    'ORDER BY c.created_at DESC, c.code ASC;',
  ].join('\n');
}

/**
 * Resiliently parse `wrangler d1 execute --json` stdout even when npx/wrangler emits preamble lines.
 */
export function parseWranglerJsonOutput(stdout) {
  const raw = String(stdout ?? '').trim();
  if (!raw) {
    throw new Error('Wrangler returned empty JSON output.');
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const start = raw.indexOf('[');
    const end = raw.lastIndexOf(']');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error(`Unable to parse Wrangler JSON output:\n${raw.slice(0, 400)}`);
    }
    parsed = JSON.parse(raw.slice(start, end + 1));
  }

  if (Array.isArray(parsed)) {
    const first = parsed[0];
    if (first && first.success === false) {
      throw new Error(`D1 query failed: ${JSON.stringify(first.error ?? first)}`);
    }
    return Array.isArray(first?.results) ? first.results : [];
  }
  if (parsed && typeof parsed === 'object') {
    if (parsed.error) {
      throw new Error(`D1 query failed: ${JSON.stringify(parsed.error)}`);
    }
    return Array.isArray(parsed.results) ? parsed.results : [];
  }
  return [];
}

/**
 * Parse CLI arguments supporting `--flag`, `--key value`, and `--key=value`.
 */
export function parseArgs(argv) {
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : '';
  const startIdx = command ? 1 : 0;

  const opts = {
    command,
    help: false,
    isLocal: false,
    unredeemed: false,
    dbName: process.env.D1_DB_NAME || DEFAULT_DB_NAME,
    count: 1,
    prefix: DEFAULT_PREFIX,
    tier: DEFAULT_TIER,
    maxDevices: DEFAULT_MAX_DEVICES,
    days: null,
    note: null,
    out: null,
  };

  for (let i = startIdx; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--local') {
      opts.isLocal = true;
      continue;
    }
    if (arg === '--remote') {
      opts.isLocal = false;
      continue;
    }
    if (arg === '--unredeemed') {
      opts.unredeemed = true;
      continue;
    }

    const eqIdx = arg.indexOf('=');
    let key = arg;
    let val;
    if (eqIdx !== -1 && arg.startsWith('--')) {
      key = arg.slice(0, eqIdx);
      val = arg.slice(eqIdx + 1);
    } else if (arg.startsWith('--')) {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option ${arg}`);
      }
      val = argv[++i];
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }

    switch (key) {
      case '--db':
        opts.dbName = String(val).trim() || DEFAULT_DB_NAME;
        break;
      case '--count':
        opts.count = Number.parseInt(val, 10);
        break;
      case '--prefix':
        opts.prefix = String(val);
        break;
      case '--tier':
        opts.tier = String(val).trim().toUpperCase() || DEFAULT_TIER;
        break;
      case '--maxDevices':
      case '--max-devices':
        opts.maxDevices = Number.parseInt(val, 10);
        break;
      case '--days':
        opts.days = Number.parseInt(val, 10);
        break;
      case '--note':
      case '--notes':
        opts.note = String(val).trim().slice(0, 500) || null;
        break;
      case '--out':
        opts.out = String(val).trim() || null;
        break;
      default:
        throw new Error(`Unknown option: ${key}`);
    }
  }

  return opts;
}

function fileTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function writeCsvFile(outPath, headers, rows) {
  const target = resolve(outPath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, rowsToCsv(headers, rows), 'utf8');
  return target;
}

function runD1Query(sql, { dbName, isLocal }) {
  const args = [
    'wrangler',
    'd1',
    'execute',
    dbName,
    isLocal ? '--local' : '--remote',
    '--json',
    '--command',
    sql,
  ];
  const res = spawnSync('npx', args, {
    cwd: WORKER_ROOT,
    encoding: 'utf8',
    shell: false,
    maxBuffer: 20 * 1024 * 1024,
  });

  if (res.error) {
    throw new Error(`Failed to run npx wrangler: ${res.error.message}`);
  }
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`wrangler d1 execute exited with code ${res.status}:\n${detail}`);
  }
  return parseWranglerJsonOutput(res.stdout);
}

async function handleGenerate(opts) {
  if (!Number.isInteger(opts.count) || opts.count < 1 || opts.count > 500) {
    throw new Error('--count must be an integer between 1 and 500.');
  }
  if (!Number.isInteger(opts.maxDevices) || opts.maxDevices < 1 || opts.maxDevices > 50) {
    throw new Error('--maxDevices must be an integer between 1 and 50.');
  }
  if (opts.days !== null && (!Number.isInteger(opts.days) || opts.days < 1 || opts.days > 3650)) {
    throw new Error('--days must be an integer between 1 and 3650.');
  }

  const createdAt = new Date().toISOString();
  const expiresAt =
    opts.days !== null ? new Date(Date.now() + opts.days * 24 * 60 * 60 * 1000).toISOString() : null;

  const accepted = [];
  const seen = new Set();

  for (let round = 0; round < 10 && accepted.length < opts.count; round++) {
    const needed = opts.count - accepted.length;
    const candidates = [];
    while (candidates.length < needed) {
      const code = generateCouponCode(opts.prefix);
      if (seen.has(code)) continue;
      seen.add(code);
      candidates.push(code);
    }

    const hashEntries = candidates.map(code => {
      const hash = hashCouponCode(code);
      return { code, hash, stored: `sha256:${hash}` };
    });
    const hashList = hashEntries.map(e => sqlString(e.hash)).join(', ');
    const codeList = hashEntries.map(e => sqlString(e.code)).join(', ');
    const storedList = hashEntries.map(e => sqlString(e.stored)).join(', ');
    const existingRows = runD1Query(
      `SELECT code, code_hash FROM activation_coupons WHERE code_hash IN (${hashList}) OR code IN (${storedList}) OR code IN (${codeList});`,
      opts,
    );
    const existingHashes = new Set(existingRows.map(r => String(r.code_hash ?? '').toLowerCase()).filter(Boolean));
    const existingCodes = new Set(existingRows.map(r => String(r.code ?? '').toUpperCase()).filter(Boolean));

    for (const entry of hashEntries) {
      if (!existingHashes.has(entry.hash) && !existingCodes.has(entry.stored.toUpperCase()) && !existingCodes.has(entry.code.toUpperCase())) {
        accepted.push(entry.code);
      }
    }
  }

  if (accepted.length < opts.count) {
    throw new Error(`Unable to generate ${opts.count} unique coupon codes after multiple checks.`);
  }

  const records = accepted.map(code => {
    const codeHash = hashCouponCode(code);
    return {
      id: randomUUID(),
      code,
      code_hash: codeHash,
      stored_code: `sha256:${codeHash}`,
      code_preview: maskCouponCode(code),
      tier: opts.tier,
      max_devices: opts.maxDevices,
      entitlement_days: 14,
      status: 'ACTIVE',
      expires_at: expiresAt ?? '',
      note: opts.note ?? '',
      created_at: createdAt,
    };
  });

  for (let i = 0; i < records.length; i += INSERT_CHUNK_SIZE) {
    const chunk = records.slice(i, i + INSERT_CHUNK_SIZE);
    const valuesSql = chunk
      .map(
        r =>
          `(${sqlString(r.id)}, ${sqlString(r.stored_code)}, ${sqlString(r.code_hash)}, ${sqlString(r.code_preview)}, ${sqlString(r.tier)}, ${sqlInt(r.max_devices)}, ${sqlInt(r.entitlement_days)}, 'ACTIVE', ${sqlString(r.expires_at || null)}, ${sqlString(r.note || null)}, ${sqlString(r.created_at)})`,
      )
      .join(',\n');
    const insertSql =
      `INSERT INTO activation_coupons (id, code, code_hash, code_preview, tier, max_devices, entitlement_days, status, expires_at, notes, created_at)\nVALUES\n${valuesSql};`;
    runD1Query(insertSql, opts);
  }

  const outPath = opts.out || `coupons-${fileTimestamp()}.csv`;
  const writtenPath = writeCsvFile(outPath, GENERATE_CSV_HEADERS, records);

  console.log(
    `Generated ${records.length} ACTIVE coupon(s) into ${opts.dbName} (${opts.isLocal ? 'local' : 'remote'})`,
  );
  console.log(`CSV written to: ${writtenPath}`);
}

async function handleExport(opts) {
  const sql = buildExportQuery({ unredeemed: opts.unredeemed });
  const rows = runD1Query(sql, opts);
  const outPath = opts.out || `coupons-export-${fileTimestamp()}.csv`;
  const writtenPath = writeCsvFile(outPath, EXPORT_CSV_HEADERS, rows);

  console.log(
    `Exported ${rows.length} active${opts.unredeemed ? ' unredeemed' : ''} coupon(s) from ${opts.dbName} (${opts.isLocal ? 'local' : 'remote'})`,
  );
  console.log(`CSV written to: ${writtenPath}`);
}

function printHelp() {
  console.log(`TraceX Auth Worker — Bulk Coupon CLI (D1)

Usage:
  node scripts/coupons-cli.mjs generate [options]
  node scripts/coupons-cli.mjs export [options]

Shared options:
  --local                Target local Wrangler D1 database
  --remote               Target remote Cloudflare D1 database (default)
  --db <name>            D1 database name (default: ${DEFAULT_DB_NAME} or $D1_DB_NAME)
  --out <path>           Output CSV file path
  -h, --help             Show this help message

Generate options:
  --count <n>            Number of coupons to create (1..500, default: 1)
  --prefix <prefix>      Code prefix (default: ${DEFAULT_PREFIX})
  --tier <tier>          Coupon tier (default: ${DEFAULT_TIER})
  --maxDevices <n>       Max devices per coupon (1..50, default: ${DEFAULT_MAX_DEVICES})
  --days <n>             Expiry window in days from now (optional)
  --note <text>          Optional batch note stored in activation_coupons.notes

Export options:
  --unredeemed           Export only ACTIVE coupons not yet redeemed by any user`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.command) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  if (opts.command === 'generate') {
    await handleGenerate(opts);
    return;
  }
  if (opts.command === 'export') {
    await handleExport(opts);
    return;
  }

  throw new Error(`Unknown subcommand "${opts.command}". Use "generate" or "export".`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(`[coupons-cli] Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
