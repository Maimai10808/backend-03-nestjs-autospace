#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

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

export POSTGRES_USER=autospace POSTGRES_DB=autospace
POSTGRES_PASSWORD=$(random_hex 16)
export POSTGRES_PASSWORD
container=$(docker run --rm -d --name "autospace-api-verify-$(random_hex 6)" \
  -e POSTGRES_USER -e POSTGRES_DB -e POSTGRES_PASSWORD \
  -p 127.0.0.1::5432 postgres:17)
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
pnpm db:generate
pnpm build
pnpm db:migrate
node dist/seed.js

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
verify_mode mock scripts/verify-visit.mjs scripts/verify-valet.mjs
echo "Expect seven deliberate constraint errors (23514) when checking task and timeline rollback."
verify_mode off scripts/verify-visit-db.mjs scripts/verify-valet-db.mjs
echo "PASS lesson 9 — all checks completed"
