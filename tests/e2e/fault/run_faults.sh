#!/usr/bin/env bash
# WBS-12.2d. Only target the disposable demo project created by make fault-test.
set -euo pipefail
cd "$(dirname "$0")/../../.."
export MSYS_NO_PATHCONV=1
export ENVIRONMENT=local AI_PROVIDER=mock AI_MOCK_MODE=succeed LOGIN_RATE_LIMIT_ATTEMPTS=100000
compose=(docker compose -p aic-fault --env-file .env.example -f docker-compose.yml -f docker-compose.demo.yml)
limit=${FAULT_RESTART_WAIT_SECONDS:-60}
[[ $limit =~ ^[1-9][0-9]*$ ]] || exit 2
services=(postgres redis minio elasticsearch kafka backend ai-worker event-relay search-indexer frontend)
results=()
failures=0
active=
mock_changed=0
record() {
    local row
    row="| $1 | $2 | $(date -u +%F) |"
    results+=("$row")
    echo "$row"
    if [[ $2 == FAIL* ]]; then failures=1; fi
}

healthy() {
    local id=$1 deadline=$2 previous=${3:-} state
    while (( SECONDS <= deadline )); do
        state=$(docker inspect -f '{{.State.Health.Status}} {{.State.StartedAt}}' "$id") || return 1
        if [[ $state == healthy\ * && ${state#* } != "$previous" ]]; then
            (( SECONDS <= deadline ))
            return
        fi
        sleep 1
    done
    return 1
}

restore() {
    if [[ -n $active ]]; then
        docker start "$active" >/dev/null || return 1
        healthy "$active" "$((SECONDS + 150))" || return 1
        active=
    fi
}

# shellcheck disable=SC2329 # Invoked by the EXIT trap below.
finish() {
    restore || echo "Recovery failed for $active" >&2
    if (( mock_changed )); then
        "${compose[@]}" up -d --no-deps --wait ai-worker || echo "Check ai-worker" >&2
    fi
    printf '\n| Case | Result | Date (UTC) |\n| --- | --- | --- |\n'
    printf '%s\n' "${results[@]}"
}
trap finish EXIT
trap 'exit 130' INT TERM

suite=${FAULT_SUITE:-all}
case $suite in
    all|outages|restarts) ;;
    *) echo "FAULT_SUITE must be all, outages or restarts" >&2; exit 2 ;;
esac

# Explicit project and sample environment keep developer data out of fault tests.
export E2E_BROWSERS=chromium E2E_BASE_URL=http://localhost:3000 E2E_API_URL=http://localhost:8000
export VITE_API_URL=$E2E_API_URL FRONTEND_PORT=3000
: "${E2E_ADMIN_USERNAME:?Run make fault-test}" "${E2E_ADMIN_PASSWORD:?Run make fault-test}"
export SEED_ADMIN_USERNAME=$E2E_ADMIN_USERNAME SEED_ADMIN_EMAIL=$E2E_ADMIN_USERNAME@example.com
export SEED_ADMIN_PASSWORD=$E2E_ADMIN_PASSWORD
cli=tests/e2e/node_modules/playwright/cli.js
node "$cli" --version
"${compose[@]}" up -d --build --wait --wait-timeout 240
"${compose[@]}" run --rm --no-deps migrator python scripts/seed.py

check() {
    local label=$1
    shift
    if node "$cli" test --project=chromium --workers=2 --retries=0 --reporter=list \
        --output="tests/e2e/test-results/fault-$label" "$@"; then
        record "$label" PASS
    else
        record "$label" FAIL
    fi
}

outage() {
    local service=$1 scenario=$2
    local id
    id=$("${compose[@]}" ps -q "$service")
    healthy "$id" "$((SECONDS + 90))"
    active=$id
    export FAULT_CONTAINER=$active FAULT_SERVICE=$service
    echo "Testing $scenario with $service unavailable"
    # Redis and database tests stop the service after establishing a valid session.
    case $service in
        redis|postgres) ;;
        *) docker stop "$active" >/dev/null ;;
    esac
    if [[ $scenario == NFR-22 ]]; then
        check "$scenario-$service-core" --config=tests/e2e/playwright.config.ts --grep @core
    fi
    check "$scenario-$service" --config=tests/e2e/fault/playwright.config.ts --grep "@${service%-worker}$"
    restore
}

if [[ $suite != restarts ]]; then
    outage elasticsearch NFR-22
    outage kafka NFR-22
    # A stopped worker cannot execute the failing mock. Test the two paths separately.
    mock_changed=1
    AI_MOCK_MODE=fail "${compose[@]}" up -d --no-deps --wait ai-worker
    check NFR-22-provider-core --config=tests/e2e/playwright.config.ts --grep @core
    check NFR-22-provider --config=tests/e2e/fault/playwright.config.ts --grep '@ai$'
    outage ai-worker NFR-22
    "${compose[@]}" up -d --no-deps --wait ai-worker
    mock_changed=0
    outage minio NFR-23
    outage redis NFR-23
    outage postgres NFR-23
fi

if [[ $suite != outages ]]; then
    for service in "${services[@]}"; do
        id=$("${compose[@]}" ps -q "$service")
        healthy "$id" "$((SECONDS + 90))"
        before=$(docker inspect -f '{{.State.StartedAt}}' "$id")
        active=$id
        echo "Checking automatic restart of $service"
        start=$SECONDS
        docker kill "$id" >/dev/null
        if healthy "$id" "$((start + limit))" "$before"; then
            active=
            record "NFR-21 / $service" "PASS ($((SECONDS - start)) s)"
        else
            record "NFR-21 / $service" "FAIL (limit $limit s)"
            restore
        fi
    done
fi
exit "$failures"
