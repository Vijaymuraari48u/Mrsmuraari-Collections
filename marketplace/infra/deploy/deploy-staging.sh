#!/usr/bin/env bash
# Deploys a staging package (made by infra/release/pack-staging.mjs) on the STAGING VPS. Never run on the live site.
#
#   sudo -u deploy bash deploy-staging.sh /path/to/mm-staging-YYYYMMDD-HHMM.tar.gz
#
# Layout under $BASE (default /var/www/mm-staging):
#   releases/<stamp>/marketplace   one folder per deployment (the last 3 are kept)
#   current -> releases/<stamp>    the running version
#   shared/api.env                 filled-in copy of apps/api/.env.staging.example
#   shared/web.env                 filled-in copy of apps/web/.env.staging.example
#   shared/storage/                uploads and product images (kept across deployments)
#   shared/storage-private/        KYC documents, payment screenshots, import files (never served publicly; kept across deployments)
#   shared/backups/                database backup taken before every migration
#
# Steps: safety checks → unpack → install → build → back up DB → migrate → switch → restart → health check.
# If the health check fails, it switches back to the previous version automatically.
set -euo pipefail

PKG="${1:?Usage: deploy-staging.sh <package.tar.gz>}"
BASE="${BASE:-/var/www/mm-staging}"
STAMP="$(date +%Y%m%d-%H%M%S)"
REL="$BASE/releases/$STAMP"
SHARED="$BASE/shared"
say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }
envget() { grep -E "^$1=" "$SHARED/api.env" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

say "Safety checks"
[ -f "$PKG" ] || die "package not found: $PKG"
[ -f "$SHARED/api.env" ] && [ -f "$SHARED/web.env" ] || die "fill in $SHARED/api.env and $SHARED/web.env first (from the .env.staging.example files)"
[ "$(envget APP_ENV)" = "staging" ] || die "APP_ENV in api.env must be 'staging' on this server"
grep -qE '^NEXT_PUBLIC_APP_ENV=staging' "$SHARED/web.env" || die "NEXT_PUBLIC_APP_ENV in web.env must be 'staging'"
DBURL="$(envget DATABASE_URL)"
case "$DBURL" in *u694130891_*) die "DATABASE_URL points at a live PHP-site database. Use the separate staging database." ;; esac
case "$(envget RAZORPAY_KEY_ID)" in rzp_live_*) die "RAZORPAY_KEY_ID is a LIVE key. Use Razorpay TEST keys on staging." ;; esac
[ "$(envget SHIPPING_LIVE_BOOKINGS)" != "true" ] || die "SHIPPING_LIVE_BOOKINGS=true is not allowed on staging"
for v in RAZORPAY_API_BASE SHIPROCKET_API_BASE ITHINK_API_BASE GOOGLE_TOKENINFO_URL; do
  [ -z "$(envget $v)" ] || die "$v is a development-only setting: remove it from api.env"
done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>22?0:1)' || die "Node.js 22.12+ (or 20.19+) is required"
command -v pm2 >/dev/null || die "pm2 is not installed (npm i -g pm2)"
command -v mysqldump >/dev/null || die "mysqldump is not installed (it backs up the staging database before migrations)"

say "Unpacking into $REL"
mkdir -p "$REL" "$SHARED/storage" "$SHARED/storage-private" "$SHARED/backups"
chmod 700 "$SHARED/storage-private"
tar -xzf "$PKG" -C "$REL"
APP="$REL/marketplace"
[ -f "$APP/package-lock.json" ] || die "package looks incomplete (no package-lock.json)"
ln -sfn "$SHARED/api.env" "$APP/apps/api/.env"
ln -sfn "$SHARED/web.env" "$APP/apps/web/.env.production.local"
rm -rf "$APP/apps/api/storage"; ln -sfn "$SHARED/storage" "$APP/apps/api/storage"
rm -rf "$APP/apps/api/storage-private"; ln -sfn "$SHARED/storage-private" "$APP/apps/api/storage-private"

say "Installing and building (this takes a few minutes)"
cd "$APP"
npm ci --no-audit --no-fund
npm run db:generate
# Lint and type-checks already passed before packaging; skipping them here keeps the build within a small VPS's memory.
MM_SERVER_BUILD=1 NODE_OPTIONS="--max-old-space-size=3072" npm run build

say "Backing up the staging database before migrations"
node -e '
  const u = new URL(process.argv[1]);
  const q = (s) => "\x27" + s.replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
  console.log(`export MYSQL_PWD=${q(decodeURIComponent(u.password))}; DB_HOST=${q(u.hostname)}; DB_PORT=${q(u.port || "3306")}; DB_USER=${q(decodeURIComponent(u.username))}; DB_NAME=${q(u.pathname.slice(1))}`);
' "$DBURL" > "$REL/.dbenv"
# shellcheck disable=SC1091
. "$REL/.dbenv"; rm -f "$REL/.dbenv"
BACKUP="$SHARED/backups/$DB_NAME-$STAMP.sql.gz"
mysqldump --single-transaction --routines --no-tablespaces -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" | gzip > "$BACKUP"
unset MYSQL_PWD
echo "Backup: $BACKUP"

say "Applying database migrations (adds tables only; never resets data)"
(cd apps/api && npx prisma migrate deploy && npx prisma migrate status)

say "Switching to the new version and restarting"
PREV="$(readlink -f "$BASE/current" 2>/dev/null || true)"
ln -sfn "$REL" "$BASE/current"
cd "$BASE/current/marketplace"
pm2 delete mm-api mm-web >/dev/null 2>&1 || true
pm2 start infra/pm2/ecosystem.config.cjs
pm2 save >/dev/null

say "Health check"
ok=0
for i in $(seq 1 30); do
  if curl -fsS -m 5 http://127.0.0.1:4000/health >/dev/null && curl -fsS -m 10 -o /dev/null http://127.0.0.1:3000/; then ok=1; break; fi
  sleep 3
done
if [ "$ok" != 1 ]; then
  echo "Health check FAILED: pm2 logs mm-api / mm-web"
  if [ -n "$PREV" ] && [ -d "$PREV" ]; then
    echo "Switching back to $PREV"
    ln -sfn "$PREV" "$BASE/current"; cd "$BASE/current/marketplace"
    pm2 delete mm-api mm-web >/dev/null 2>&1 || true; pm2 start infra/pm2/ecosystem.config.cjs; pm2 save >/dev/null
    echo "Note: database migrations from this attempt stay applied; restore $BACKUP only if the old version needs it."
  fi
  exit 1
fi
(cd apps/api && npm run --silent check:providers) || echo "(check:providers reported a problem: see above)"

say "Done: $(basename "$REL") is live on staging. Keeping the 3 newest releases."
ls -1dt "$BASE"/releases/* | tail -n +4 | xargs -r rm -rf
