# TraceX Auth Worker (Cloudflare Workers + D1)

Backend komuniti **TraceX Litar Broad** untuk pengesahan Google OAuth, pengurusan kupon pengaktifan, had peranti, dan pengesahan token *entitlement* secara terasing (tidak mengubah logik pemapar papan atau `isolateBoardview: true` dalam projek utama).

## Skema Pangkalan Data (`schema.sql` & `migrations/`)
- `users`: akaun pengguna Google (`google_sub`, `email`, `name`, `picture`, `role`, `last_login_at`).
- `activation_coupons`: kupon (`code` berformat `sha256:<hash>`, `code_hash` unik, `code_preview` bertopeng, `tier`, `max_devices`, `entitlement_days` lalai `14`, `status` `ACTIVE`/`REVOKED`, `expires_at`, `redeemed_by_user_id`, `redeemed_at`).
- `device_activations`: pengaktifan peranti dengan kekangan `UNIQUE(coupon_id, device_fingerprint)` dan had **1 slot `desktop` + 1 slot `mobile`** setiap akaun.
- Migrasi naik taraf D1 sedia ada: `migrations/0002_device_slots.sql`, diikuti `migrations/0003_coupon_hashes.sql`.

## Titik Akhir API & Panel Admin
| Kaedah | Laluan | Auth | Penerangan |
| --- | --- | --- | --- |
| `OPTIONS` | `*` | - | Preflight CORS |
| `GET` | `/health` | - | Status worker dan sambungan D1 |
| `GET` | `/admin` | Kunci admin di UI (`sessionStorage`) | Panel web **Admin Kupon** berasingan (terasing daripada WebApp / `.exe`) |
| `GET` | `/admin/coupons` | `x-admin-key` | Senarai kupon bertopeng + ringkasan KPI + status slot `desktop` & `mobile` |
| `POST` | `/admin/coupons/generate` | `x-admin-key` | Jana kupon `TX-PRO-...` (plaintext dipulangkan sekali sahaja; D1 simpan hash SHA-256) |
| `POST` | `/admin/coupons/revoke` | `x-admin-key` | Batalkan kupon (guna `couponId` atau `code`) dan semua peranti aktif |
| `POST` | `/auth/google` | Google ID token | Sahkan token Google, upsert `users`, pulangkan `sessionToken` JWT HS256 & `activeCoupon` |
| `POST` | `/coupons/redeem` | `Bearer <sessionToken>` | Ikat kupon (semak hash SHA-256), kuat kuasa 1 desktop + 1 mobile, pulangkan `entitlementToken` |
| `POST` | `/entitlement/verify` | `entitlementToken` / Bearer | Sahkan tandatangan JWT HS256, `deviceFingerprint`, serta status langsung kupon & peranti |
| `GET` | `/devices/status` | `Bearer <sessionToken>` | Status slot `desktop` (0/1) & `mobile` (0/1) |
| `POST` | `/devices/release` | `Bearer <sessionToken>` | Lepaskan slot peranti aktif |

## Persediaan Tempatan
```bash
npm install
cp .dev.vars.example .dev.vars   # isi nilai ujian tempatan — JANGAN commit .dev.vars
npm test
npm run db:migrate:local
npm run dev
```

## Deploy ke Cloudflare (D1 sedia ada)
```bash
# Jalankan migrasi naik taraf 0003 jika D1 sudah ada:
npx wrangler d1 execute tracex_auth_db --file=./migrations/0003_coupon_hashes.sql --remote

# Atau untuk D1 baharu:
# npx wrangler d1 execute tracex_auth_db --file=./schema.sql --remote

npx wrangler secret put JWT_SECRET
npx wrangler secret put ADMIN_API_KEY
npx wrangler deploy
```

> Buka `https://<worker-url>/admin` untuk menggunakan Panel **Admin Kupon** (kunci `ADMIN_API_KEY` tidak pernah dimasukkan ke dalam kod frontend atau installer `.exe`).

## Verifikasi `curl`
```bash
curl -sS https://<worker-url>/health

curl -sS -X POST https://<worker-url>/admin/coupons/generate \
  -H "Content-Type: application/json" \
  -H "x-admin-key: <ADMIN_API_KEY>" \
  -d '{"count":1,"prefix":"TX-PRO","tier":"PRO","entitlementDays":14,"maxDevices":2}'

curl -sS "https://<worker-url>/admin/coupons?limit=20" \
  -H "x-admin-key: <ADMIN_API_KEY>"
```

## Pengurusan Kupon Pukal (CLI `scripts/coupons-cli.mjs`)
Lalai menyasarkan D1 **`--remote`**; tambah **`--local`** untuk pangkalan data D1 tempatan. Fail `*.csv` diabaikan secara automatik oleh `.gitignore`. Kod disimpan sebagai hash SHA-256 + `code_preview` dalam D1, manakala CSV tempatan menyimpan kod penuh untuk diedarkan.

```bash
# Tempatan (--local)
node scripts/coupons-cli.mjs generate --count 3 --local --out /tmp/test-coupons.csv
node scripts/coupons-cli.mjs export --local --out /tmp/test-export.csv
node scripts/coupons-cli.mjs export --local --unredeemed --out /tmp/test-unredeemed.csv

# Jauh (--remote, lalai)
npm run coupons:generate -- --count 50 --prefix TX-PRO --tier PRO --maxDevices 2 --days 30 --note "Batch Disember" --out ./exports/batch-dec.csv
npm run coupons:export -- --unredeemed --out ./exports/unredeemed.csv
```
