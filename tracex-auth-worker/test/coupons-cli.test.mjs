import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EXPORT_CSV_HEADERS,
  buildExportQuery,
  escapeCsvCell,
  generateCouponCode,
  hashCouponCode,
  maskCouponCode,
  parseArgs,
  parseWranglerJsonOutput,
  rowsToCsv,
  sqlString,
} from '../scripts/coupons-cli.mjs';

test('generateCouponCode uses <PREFIX>-XXXX-XXXX with default TX-PRO and sanitized custom prefix', () => {
  const def = generateCouponCode();
  assert.match(def, /^TX-PRO-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);

  const custom = generateCouponCode('vip-my!');
  assert.match(custom, /^VIP-MY-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
});

test('hashCouponCode normalizes case/whitespace and maskCouponCode keeps prefix + tail only', () => {
  const h1 = hashCouponCode('tx-pro-abcd-9k2m');
  const h2 = hashCouponCode('  TX-PRO-ABCD-9K2M  ');
  assert.equal(h1, h2);
  assert.match(h1, /^[a-f0-9]{64}$/);
  assert.equal(maskCouponCode('TX-PRO-ABCD-9K2M'), 'TX-PRO-••••-9K2M');
});

test('sqlString handles NULL, NUL byte stripping, and single-quote escaping', () => {
  assert.equal(sqlString(null), 'NULL');
  assert.equal(sqlString(undefined), 'NULL');
  assert.equal(sqlString(''), 'NULL');
  assert.equal(sqlString("Kedai O'Brien\0 KL"), "'Kedai O''Brien KL'");
});

test('escapeCsvCell and rowsToCsv quote commas, quotes, and newlines properly', () => {
  assert.equal(escapeCsvCell('simple'), 'simple');
  assert.equal(escapeCsvCell('Kedai O\'Brien, "KL"'), '"Kedai O\'Brien, ""KL"""');
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');

  const csv = rowsToCsv(
    ['code', 'note'],
    [{ code: 'TX-PRO-AAAA-BBBB', note: 'Batch 1, "KL"' }],
  );
  assert.equal(csv, 'code,note\nTX-PRO-AAAA-BBBB,"Batch 1, ""KL"""\n');
});

test('parseArgs defaults to --remote and supports --local, --unredeemed, and value flags', () => {
  const remoteDef = parseArgs(['export']);
  assert.equal(remoteDef.command, 'export');
  assert.equal(remoteDef.isLocal, false);
  assert.equal(remoteDef.unredeemed, false);

  const genOpts = parseArgs([
    'generate',
    '--count', '5',
    '--prefix=VIP',
    '--tier', 'SHOP',
    '--maxDevices', '3',
    '--days', '30',
    '--note', "O'Brien Batch",
    '--local',
    '--out', '/tmp/out.csv',
  ]);
  assert.equal(genOpts.command, 'generate');
  assert.equal(genOpts.isLocal, true);
  assert.equal(genOpts.count, 5);
  assert.equal(genOpts.prefix, 'VIP');
  assert.equal(genOpts.tier, 'SHOP');
  assert.equal(genOpts.maxDevices, 3);
  assert.equal(genOpts.days, 30);
  assert.equal(genOpts.note, "O'Brien Batch");
  assert.equal(genOpts.out, '/tmp/out.csv');
});

test('buildExportQuery selects required columns, aliases notes AS note, and filters --unredeemed', () => {
  const allActive = buildExportQuery({ unredeemed: false });
  assert.match(allActive, /COALESCE\(c\.code_preview, c\.code\) AS code/);
  assert.match(allActive, /c\.status = 'ACTIVE'/);
  assert.match(allActive, /LEFT JOIN users u ON u\.id = c\.redeemed_by_user_id/);
  assert.match(allActive, /d\.is_active = 1 AND d\.revoked_at IS NULL/);
  assert.match(allActive, /AS active_devices/);
  assert.match(allActive, /u\.email AS redeemed_by_email/);
  assert.match(allActive, /c\.notes AS note/);
  assert.doesNotMatch(allActive, /redeemed_by_user_id IS NULL/);

  const onlyUnredeemed = buildExportQuery({ unredeemed: true });
  assert.match(onlyUnredeemed, /c\.redeemed_by_user_id IS NULL/);
  assert.deepEqual(EXPORT_CSV_HEADERS, [
    'code',
    'tier',
    'max_devices',
    'active_devices',
    'status',
    'expires_at',
    'redeemed_by_email',
    'redeemed_at',
    'note',
  ]);
});

test('parseWranglerJsonOutput parses JSON even with preamble log lines', () => {
  const noisy = `npm notice run wrangler d1 execute\n[\n  {\n    "results": [{"code": "TX-PRO-2345-6789"}],\n    "success": true\n  }\n]\n`;
  const rows = parseWranglerJsonOutput(noisy);
  assert.deepEqual(rows, [{ code: 'TX-PRO-2345-6789' }]);
});
