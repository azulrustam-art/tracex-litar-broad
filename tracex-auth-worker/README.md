# TraceX Auth Worker (Cloudflare Workers + D1)

Backend komuniti **TraceX Litar Broad** untuk pengesahan Google OAuth, pengurusan kupon pengaktifan, had peranti, dan pengesahan token *entitlement* secara terasing (tidak mengubah logik pemapar papan atau `isolateBoardview: true` dalam projek utama).

## Skema Pangkalan Data (`schema.sql`)
- `users`: akaun pengguna Google (`google_sub`, `email`, `name`, `picture`, `role`, `last_login_at`).
- `activation_coupons`: kupon (`code` unik, `tier`, `max_devices`, `status` `ACTIVE`/`REVOKED`, `expires_at`, `redeemed_by_user_id`, `redeemed_at`).
- `device_activations`: pengaktifan peranti dengan kekangan `UNIQUE(coupon_id, device_fingerprint)`.

## Titik Akhir API
| Kaedah | Laluan | Auth | Penerangan |
| --- | --- | --- | --- |
| `OPTIONS` | `*` | - | Preflight CORS |
| `GET` | `/health` | - | Status worker dan sambungan D1 |
| `POST` | `/auth/google` | Google ID token | Sahkan token Google, upsert `users`, pulangkan `sessionToken` JWT HS256 & `activeCoupon` |
| `POST` | `/admin/coupons/generate` | `x-admin-key` | Jana kupon rawak kriptografi |
| `POST` | `/admin/coupons/revoke` | `x-admin-key` | Batalkan kupon dan semua peranti aktif |
| `POST` | `/coupons/redeem` | `Bearer <sessionToken>` | Ikat kupon ke akaun, semak `max_devices`, pulangkan `entitlementToken` |
| `POST` | `/entitlement/verify` | `entitlementToken` / Bearer | Sahkan tandatangan JWT HS256, `deviceFingerprint`, serta status langsung kupon & peranti |

## Persediaan Tempatan
```bash
npm install
cp .dev.vars.example .dev.vars   # isi nilai ujian tempatan — JANGAN commit .dev.vars
npm test
npm run db:migrate:local
npm run dev
```

## Deploy ke Cloudflare
```bash
npx wrangler login
npx wrangler d1 create tracex_auth_db
# Kemas kini `database_id` dalam wrangler.toml, kemudian:
npx wrangler d1 execute tracex_auth_db --file=./schema.sql --remote
npx wrangler secret put JWT_SECRET
npx wrangler secret put ADMIN_API_KEY
npx wrangler deploy
```

## Verifikasi `curl`
```bash
curl -sS https://<worker-url>/health

curl -sS -X POST https://<worker-url>/admin/coupons/generate \
  -H "Content-Type: application/json" \
  -H "x-admin-key: <ADMIN_API_KEY>" \
  -d '{"count":1,"tier":"COMMUNITY","maxDevices":2}'
```

## Pengurusan Kupon Pukal (CLI `scripts/coupons-cli.mjs`)
Lalai menyasarkan D1 **`--remote`**; tambah **`--local`** untuk pangkalan data D1 tempatan. Fail `*.csv` diabaikan secara automatik oleh `.gitignore`.

```bash
# Tempatan (--local)
node scripts/coupons-cli.mjs generate --count 3 --local --out /tmp/test-coupons.csv
node scripts/coupons-cli.mjs export --local --out /tmp/test-export.csv
node scripts/coupons-cli.mjs export --local --unredeemed --out /tmp/test-unredeemed.csv

# Jauh (--remote, lalai)
npm run coupons:generate -- --count 50 --prefix TX-PRO --tier PRO --maxDevices 2 --days 30 --note "Batch Disember" --out ./exports/batch-dec.csv
npm run coupons:export -- --unredeemed --out ./exports/unredeemed.csv
```

