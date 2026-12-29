#!/bin/sh
# First run: creates .env (mode 600) with fresh random secrets. Later runs keep it. Never prints a secret.
# Usage: ./setup.sh <staging host> <OrderzHouse staging origin>
#   e.g. ./setup.sh staging.example.com https://staging.example.org
set -eu
cd "$(dirname "$0")"
umask 077
if [ ! -f .env ]; then
  [ $# -eq 2 ] || { echo "usage: $0 <staging host> <OrderzHouse staging origin>" >&2; exit 2; }
  r() { openssl rand -hex 32; }
  cat > .env <<EOF
STAGING_HOST=$1
STAGING_DB_PASSWORD=$(r)
JWT_ACCESS_SECRET=$(r)
ACTIVATION_CODE_PEPPER=$(r)
ORDERZHOUSE_INTEGRATION_ENABLED=true
ORDERZHOUSE_BASE_URL=$2
ORDERZHOUSE_INBOUND_KEY_ID=oh-to-sh-staging-1
ORDERZHOUSE_INBOUND_SECRET=$(r)
ORDERZHOUSE_OUTBOUND_KEY_ID=sh-to-oh-staging-1
ORDERZHOUSE_OUTBOUND_SECRET=$(r)
ORDERZHOUSE_LINKING_SECRET=$(r)
EOF
  echo "created .env"
fi
docker compose build
docker compose up -d db
docker compose run --rm --no-deps -T api sh -c '
  cd /app && pnpm exec prisma db push --skip-generate >&2 &&
  sed -n "/^CREATE OR REPLACE FUNCTION/,\$p" prisma/migrations/20261229150000_orderzhouse_shared_contract_v1_u1/migration.sql > /tmp/trigger.sql &&
  pnpm exec prisma db execute --schema prisma/schema.prisma --file /tmp/trigger.sql >&2 &&
  cd apps/api && pnpm exec tsx ../../deploy/staging/seed.mts' > .seed-output
docker compose up -d
echo "Staging is up. Synthetic accounts and course values are in deploy/staging/.seed-output (mode 600)."
