#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

suite="${1:-default}"
if [[ $# -gt 1 || ( "$suite" != "default" && "$suite" != "--admin" && "$suite" != "--queries" && "$suite" != "--web" && "$suite" != "--platform" && "$suite" != "--all" ) ]]; then
  echo "Usage: bash scripts/verify-isolated.sh [--admin | --queries | --platform | --web | --all]" >&2
  exit 2
fi

postgres=(postgres:17)
query_checks=false
if [[ "$suite" == "--queries" || "$suite" == "--all" ]]; then
  query_checks=true
  postgres+=(-c shared_preload_libraries=pg_stat_statements)
fi

# 把本地演示凭据和容器名限定在本次运行，绝不复用开发库。
random_hex() { node -p 'require("node:crypto").randomBytes(Number(process.argv[1])).toString("hex")' "$1"; }
server=""
container=""
stop_server() {
  if [ -n "$server" ]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
    server=""
  fi
}
finish() {
  stop_server
  if [ -n "$container" ]; then docker stop "$container" >/dev/null; fi
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

export NODE_ENV=test HOST=127.0.0.1 SWAGGER_ENABLED=false CORS_ORIGINS=""
export POSTGRES_USER=autospace POSTGRES_DB=autospace
POSTGRES_PASSWORD=$(random_hex 16)
export POSTGRES_PASSWORD
container=$(docker run --rm -d --name "autospace-api-verify-$(random_hex 6)" \
  -e POSTGRES_USER -e POSTGRES_DB -e POSTGRES_PASSWORD \
  -p 127.0.0.1::5432 "${postgres[@]}")
host=$(docker port "$container" 5432/tcp)
[[ "$host" =~ ^127\.0\.0\.1:[0-9]+$ ]]
export DATABASE_URL="postgresql://autospace:$POSTGRES_PASSWORD@$host/autospace"
unset POSTGRES_PASSWORD
export AUTOSPACE_TEST_CONTAINER="$container" LESSON_DB_CONTAINER="$container"
export LESSON_DB_USER=autospace LESSON_DB_NAME=autospace
export AUTH_JWT_SECRET="$(random_hex 32)" AUTH_SEED_PASSWORD="$(random_hex 20)"
export VALET_CODE_SECRET="$(random_hex 32)"
export STRIPE_SECRET_KEY="" STRIPE_WEBHOOK_SECRET="whsec_$(random_hex 32)"

for _ in {1..60}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U autospace -d autospace >/dev/null; then break; fi
  sleep 0.5
done
docker exec "$container" pg_isready -h 127.0.0.1 -U autospace -d autospace
if $query_checks; then
  docker exec "$container" psql -Xq -v ON_ERROR_STOP=1 -U autospace -d autospace -c 'CREATE EXTENSION pg_stat_statements;'
fi
pnpm db:generate
pnpm build
pnpm db:migrate
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
node dist/seed.js

if [[ "$suite" == "--platform" || "$suite" == "--all" ]]; then
  node scripts/verify-platform.mjs
  if [[ "$suite" == "--platform" ]]; then exit 0; fi
fi

verify_mode() {
  export STRIPE_MODE="$1"
  PORT=$(node -e 'const server=require("node:net").createServer(); server.listen(0, "127.0.0.1", () => { console.log(server.address().port);server.close(); })')
  export PORT LESSON_API_URL="http://127.0.0.1:$PORT"
  export STRIPE_SUCCESS_URL="$LESSON_API_URL/stripe/return?session_id={CHECKOUT_SESSION_ID}"
  export STRIPE_CANCEL_URL="$LESSON_API_URL/stripe/return"
  node dist/main.js >/dev/null &
  server=$!
  for _ in {1..80}; do
    kill -0 "$server"
    if curl -fs "$LESSON_API_URL/health/ready" >/dev/null; then break; fi
    sleep 0.2
  done
  kill -0 "$server"
  curl -fsS "$LESSON_API_URL/health/ready" >/dev/null
  echo "Testing STRIPE_MODE=$STRIPE_MODE"
  shift
  for script in "$@"; do node "$script"; done
  stop_server
}

if [[ "$suite" == "--web" ]]; then
  verify_mode mock ../web/scripts/verify-stack.mjs
  verify_mode off ../web/scripts/verify-stack.mjs
  echo "PASS Web integration checks completed"
  exit 0
fi

mock_checks=()
off_checks=()
if $query_checks; then
  mock_checks+=(scripts/check-operations.mjs scripts/verify-queries.mjs)
  off_checks+=(scripts/check-operations.mjs scripts/verify-queries.mjs)
fi
if [[ "$suite" != "--queries" ]]; then
  mock_checks+=(scripts/verify-admin.mjs)
  off_checks+=(scripts/verify-admin.mjs scripts/verify-admin-db.mjs)
  echo "Rollback checks deliberately trigger PostgreSQL constraint errors (23514)."
fi
if [[ "$suite" == "--all" ]]; then
  docker exec -i "$container" psql -Xq -v ON_ERROR_STOP=1 -U autospace -d autospace < scripts/search-fixtures.sql
  mock_checks+=(scripts/verify-stripe.mjs)
  off_checks+=(scripts/verify-search.mjs scripts/verify-booking.mjs)
fi
if [[ "$suite" == "default" || "$suite" == "--all" ]]; then
  mock_checks+=(scripts/verify-visit.mjs scripts/verify-valet.mjs)
  off_checks+=(scripts/verify-visit-db.mjs scripts/verify-valet-db.mjs)
fi

if [[ "$suite" == "--all" ]]; then
  off_checks+=(scripts/verify-identity.mjs)
fi
verify_mode mock "${mock_checks[@]}"
verify_mode off "${off_checks[@]}"
if [[ "$suite" == "--all" ]]; then
  echo "PASS full API regression and platform checks"
elif $query_checks; then
  echo "PASS lesson 11 — all checks completed"
else
  echo "PASS lesson 10 — all checks completed"
fi
