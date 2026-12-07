# Deployment — Hostinger shared hosting

Hostinger's shared plans (Business / Cloud) support Node.js applications through hPanel, with SSH, MySQL and cron.
This app is designed for exactly that: one Node process, one database, no external services beyond the courier API.

> The steps below describe a typical Hostinger Node.js setup (hPanel → **Advanced → Node.js**). Menu names differ
> slightly between plans and panel versions; the concepts (Node version, app root, startup file, env vars, SSH,
> cron) are the same. If your plan has no Node.js section, use a Hostinger VPS or any Node host instead.

## 0. Requirements

- Node.js **20.19+** (Node 22 recommended)
- MySQL 8.0+ (or MariaDB 10.6+) with a dedicated database and user
- SSH access (Business/Cloud plans)
- HTTPS domain, ideally with the app at the domain root

## 1. Create the database

hPanel → **Databases → MySQL Databases**:

1. Create a database, e.g. `u123456_tasnim`.
2. Create a user with a strong password and grant it **all privileges** on that database.
3. Note the host (usually `localhost`), name, user and password.

The connection string is:

```
DATABASE_URL="mysql://USER:PASSWORD@localhost:3306/DATABASE"
```

URL-encode special characters in the password (`@` → `%40`, `#` → `%23`, etc.). Ensure the database and tables use
`utf8mb4` (the migration sets this explicitly).

## 2. Upload and install

Preferred: push the repository to Git and clone it over SSH.

```bash
cd ~/domains/your-domain.example
git clone <repository> app && cd app
npm install -g pnpm@10.20.0
pnpm install --frozen-lockfile
```

If you cannot use Git, upload a build-ready archive (without `node_modules`) over SFTP and run `pnpm install` on the
server.

## 3. Configure environment variables

Create `.env` (never commit it) from `.env.example`, or set the same values in hPanel → **Node.js → Environment
variables**:

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | MySQL connection string above |
| `APP_SECRET` | 32+ random bytes, base64 — generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `APP_URL` | `https://your-domain.example` |
| `NODE_ENV` | `production` |
| `SESSION_TTL_DAYS` | `30` (default) |
| `STEADFAST_BASE_URL` | `https://portal.packzy.com/api/v1` |
| `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY` | From the Steadfast merchant panel |
| `STEADFAST_WEBHOOK_TOKEN` | The bearer token you configure in Steadfast for callbacks |
| `STEADFAST_WEBHOOK_REQUIRE_SIGNATURE` | `false` until Steadfast is confirmed to send `X-Signature`, then `true` |
| `CRON_SECRET` | Random string; required by the cron endpoint |
| `UPLOAD_DIR` | Absolute path **outside** the app's public folder, e.g. `/home/u123456/uploads` |
| `MAX_UPLOAD_BYTES` | `5242880` (5 MB) |

Restart the application after changing environment variables.

## 4. Migrate and seed

```bash
pnpm prisma generate
pnpm db:deploy      # prisma migrate deploy — applies prisma/migrations/*
pnpm db:seed
```

The seed is idempotent: it creates the two stores, the permission catalogue, role presets, the admin user, channels,
attributes and default settings if they are missing. Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` before seeding
to avoid the default credentials, or change the password immediately after the first sign-in (the app forces this on
the seeded admin).

Never run the seed with `SEED_DEMO=true` in production.

## 5. Build and start

```bash
pnpm build          # runs prisma generate + next build
```

In hPanel → **Advanced → Node.js**:

- **Application root**: the directory containing the repository (e.g. `domains/your-domain.example/app`)
- **Application startup file**: `node_modules/next/dist/bin/next` with the argument `start`, or a small
  `server.js`/`app.js` shim if the panel requires a file
- **Node version**: 22.x
- **Application URL**: your domain
- Then **Run NPM install** (or `pnpm install`) and **Restart**

With the panel's Node.js manager, the typical startup command is:

```
pnpm start -- -p $PORT
```

Make sure the app listens on the port the panel provides (`PORT` env var), not on a hard-coded 3000.

## 6. Scheduled jobs (cron)

hPanel → **Advanced → Cron Jobs**. Add one job:

```
*/10 * * * * curl -fsS -m 120 -H "Authorization: Bearer $CRON_SECRET" https://your-domain.example/api/cron/tracking-sync >/dev/null
```

Notes:

- The endpoint enforces `CRON_SECRET`; requests without it get `401`.
- Actual polling frequency is controlled by the `courier.tracking_sync_interval_minutes` setting (default 30) and the
  batch size setting (default 25), so running cron every 10 minutes simply lets the job decide what is due.
- A database lease (`JobLock`, 300 s) prevents overlapping runs.
- Hostinger's cron minimum interval depends on the plan (often 5–15 minutes); the job tolerates any interval.

## 7. Steadfast webhooks

In the Steadfast merchant panel set the callback (webhook) URL to:

```
https://your-domain.example/api/webhooks/steadfast
```

- Use the same token as `STEADFAST_WEBHOOK_TOKEN` in the panel's auth-token field.
- If the panel shows a secret for signatures, start with `STEADFAST_WEBHOOK_REQUIRE_SIGNATURE=false`, confirm events
  arrive with a valid `X-Signature` (the app logs verification failures), then flip it to `true`.
- Duplicate deliveries are answered `200` and ignored.

## 8. Uploads

Product images can be uploaded through the product form. Set `UPLOAD_DIR` to a directory outside the deployed code
(e.g. `/home/u123456/uploads`) so a redeploy does not delete them, and make sure the Node process can write to it:

```bash
mkdir -p /home/u123456/uploads && chmod 750 /home/u123456/uploads
```

The app serves files only to authenticated users via `/api/files/[id]`; the directory itself must not be web-accessible.

## 9. Backups

The database is the only stateful component that matters:

- Enable Hostinger's daily backups for the database, and additionally schedule a nightly dump:

```bash
mysqldump --single-transaction --quick -u USER -p'PASSWORD' DATABASE | gzip > ~/backups/tasnim-$(date +%F).sql.gz
```

- Keep 30 days of dumps off the server (download them, or sync to object storage).
- Back up `UPLOAD_DIR` weekly.
- Test a restore into a scratch database at least once per quarter (`gunzip -c file.sql.gz | mysql -u USER -p DB`).

## 10. Deploying updates

```bash
cd ~/domains/your-domain.example/app
git pull
pnpm install --frozen-lockfile
pnpm db:deploy
pnpm build
# restart the application from hPanel (or: touch tmp/restart.txt if your panel uses Passenger)
```

If a release adds a migration, `db:deploy` applies only the new files. There are no destructive migrations in the
initial release; always take a database dump before applying one.

## 11. Health monitoring

Point an uptime monitor (Hostinger, UptimeRobot, BetterStack…) at:

```
GET https://your-domain.example/api/health
```

It returns `200 {"status":"ok","database":"reachable"}` or `503` when the database is unreachable. It exposes no
secrets.

## 12. Security checklist before go-live

- [ ] `APP_SECRET` is random and unique to this deployment
- [ ] `CRON_SECRET` is random; cron uses HTTPS
- [ ] Steadfast keys live only in environment variables
- [ ] `SEED_ADMIN_PASSWORD` was changed, or the seeded password was rotated at first login
- [ ] HTTPS is enforced and HSTS is on at the edge
- [ ] The MySQL user is scoped to this database (no global grants)
- [ ] `.env` is not readable by other users (`chmod 600 .env`)
- [ ] `UPLOAD_DIR` is outside the web root and not served by the web server directly
- [ ] Backups run and a restore has been tested
- [ ] `GET /api/health` is monitored

## Shared-hosting limitations

- **One Node process.** Long-running background work is not available; everything is request-driven. Cron is the only
  scheduler. This is why courier booking happens inline and tracking uses a database lease.
- **Cron granularity** is plan dependent (typically ≥5 minutes). Tracking freshness is therefore minutes, not seconds;
  staff can always force a refresh from the order screen.
- **No custom PHP/extension tuning.** Very large exports (tens of thousands of rows) should be narrowed by date range.
- **Filesystem is local.** Uploads live on this server; there is no CDN or object storage abstraction yet. Keep
  `UPLOAD_DIR` outside the deployment directory and include it in backups.
- **Process restarts** happen on deploy or panel restarts; the app is stateless apart from the database and uploads, so
  restarts are safe. In-flight courier bookings are logged in `CourierBookingAttempt` and can be retried.
