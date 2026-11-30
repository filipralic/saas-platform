#!/usr/bin/env bash
# Smoke test of a running deployment through the public entrypoint (nginx -> api -> postgres).
#   BASE_URL=http://localhost:8080 ./scripts/smoke.sh
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT

check() { # check <expected-status> <description> <curl args...>
  local expected=$1 desc=$2; shift 2
  local status
  status=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -c "$JAR" "$@")
  if [[ "$status" != "$expected" ]]; then echo "FAIL: $desc (expected $expected, got $status)"; exit 1; fi
  echo "ok   $status  $desc"
}

check 200 'SPA is served'                         "$BASE_URL/"
check 200 'SPA deep link falls back to index.html' "$BASE_URL/o/acme/projects"
check 200 'API health through the proxy'          "$BASE_URL/api/health"
check 401 'unauthenticated /me is rejected'       "$BASE_URL/api/me"
check 200 'login as the Acme viewer'              -X POST -H 'content-type: application/json' \
  -d '{"email":"viewer@acme.test","password":"Password123!"}' "$BASE_URL/api/auth/login"
check 200 'session cookie works'                  "$BASE_URL/api/me"
check 200 'own tenant is readable'                "$BASE_URL/api/orgs/acme/projects"
check 404 'other tenant is invisible'             "$BASE_URL/api/orgs/globex/projects"
check 403 'viewer cannot create projects'         -X POST -H 'content-type: application/json' \
  -d '{"name":"nope"}' "$BASE_URL/api/orgs/acme/projects"
check 415 'form posts are rejected (CSRF guard)'  -X POST -H 'content-type: application/x-www-form-urlencoded' \
  -d 'name=nope' "$BASE_URL/api/orgs/acme/projects"
echo "Smoke test passed"
