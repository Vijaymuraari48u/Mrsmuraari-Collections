#!/usr/bin/env bash
# Switches the STAGING server back to the previous release folder and restarts. The database is not changed;
# to restore it as well, use a backup from shared/backups (see docs/DEPLOYMENT-STAGING.md §6).
#   bash rollback-staging.sh            # previous release
#   bash rollback-staging.sh 20261212-101500   # a specific release
set -euo pipefail
BASE="${BASE:-/var/www/mm-staging}"
CUR="$(basename "$(readlink -f "$BASE/current")")"
if [ -n "${1:-}" ]; then TARGET="$BASE/releases/$1"; else TARGET="$(ls -1dt "$BASE"/releases/* | grep -v "/$CUR\$" | head -1)"; fi
[ -d "$TARGET/marketplace" ] || { echo "No release to roll back to (current: $CUR)"; exit 1; }
echo "Rolling back: $CUR -> $(basename "$TARGET")"
ln -sfn "$TARGET" "$BASE/current"
cd "$BASE/current/marketplace"
pm2 delete mm-api mm-web >/dev/null 2>&1 || true
pm2 start infra/pm2/ecosystem.config.cjs && pm2 save >/dev/null
for i in $(seq 1 30); do curl -fsS -m 5 http://127.0.0.1:4000/health >/dev/null && curl -fsS -m 10 -o /dev/null http://127.0.0.1:3000/ && { echo "Healthy."; exit 0; }; sleep 3; done
echo "Health check failed after rollback: pm2 logs mm-api / mm-web"; exit 1
