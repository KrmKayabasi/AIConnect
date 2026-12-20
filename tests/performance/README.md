# Performance tests (WBS-12.3b)

The load test and the timing tests for the performance NFRs. They run against the
production-like demo stack of `make demo` (`docker-compose.demo.yml`: no `--reload`, no
bind mounts, the demo memory limits), the setup the NFRs are stated for.

| Test | NFR | Target | Make target | Tool |
| --- | --- | --- | --- | --- |
| TS-73 | NFR-09 | Reads and non-media writes: p95 ≤ 300 ms with 100 users | `make load-test` | Locust (`locustfile.py`) |
| TS-74 | NFR-10 | Search: p95 ≤ 500 ms with 100 users | `make load-test` | Locust (`locustfile.py`) |
| TS-75 | NFR-11 | Max-size upload: image p95 ≤ 2 s, video p95 ≤ 10 s | `make perf-upload` | `timing.py upload` |
| TS-77 | NFR-13 | No provider answer in 60 s → request *failed* | `make perf-ai-timeout` | `timing.py ai-timeout` |
| TS-77 | NFR-13 | Real provider: text/image ≤ 10 s, video ≤ 30 s | `make perf-ai-real` | `timing.py ai-real` |

The results go in [RESULTS.md](RESULTS.md).

## Files

- `locustfile.py`: the 100-user mix of Test Spec §4.2.
- `timing.py`: the upload and AI timing tests (standard library and `requests` only).
- `machine-info.sh`: prints the date, commit, CPU, RAM and Docker resources for RESULTS.md.
- `requirements.txt`: Locust, for running the files outside Docker.
- `reports/`: created by the runs and ignored by Git.

## Running

```bash
make demo             # the demo stack with the demo dataset, indexed
make load-test        # TS-73/74, about 11 minutes
make perf-upload      # TS-75
make perf-ai-timeout  # TS-77, timeout path (mock provider)
make perf-ai-real     # TS-77, real provider: only with a key in .env, within the free tier (R-10)
```

Each target first loads the performance seed (`make perf-seed`: 200 members, 2,000 follows,
10,000 posts; RNG seed 42), which does nothing if it is already there. `load-test` also
rebuilds the search indices so the seed is searchable. Locust and the timing scripts run in
the `locustio/locust` image, in a container on the demo stack's network, on the same machine
as the stack; they call the backend at `http://backend:8000`.

Settings (Make variables, e.g. `make load-test LOAD_TEST_RUN_TIME=5m`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `LOAD_TEST_USERS` | `100` | Concurrent simulated users |
| `LOAD_TEST_SPAWN_RATE` | `10` | Users started per second |
| `LOAD_TEST_RUN_TIME` | `10m` | Measured time, after the ramp-up (`--reset-stats`) |
| `PERF_USER_PASSWORD` | `Perf_test_password_123` | Password of the `perf_user_*` members |
| `AI_TIMING_VIDEO` | *(empty)* | An MP4 of at most 10 MiB for the 2 video requests of `perf-ai-real` |
| `LOCUST_IMAGE` | `locustio/locust:2.48.0` | Load-generator image |

Environment variables read by `locustfile.py`: `LOAD_TEST_WAIT_MIN`/`MAX` (think time between
a user's requests, default 1–3 s), `LOAD_TEST_MAX_ERROR_PCT` (default 1),
`LOAD_TEST_ENFORCE_TARGETS` (default 1: exit code 1 when a bucket misses its target).

### The settings of the run

Every value is the limits table's (Design Spec §3) with one exception: while a target runs,
the backend gets `LOGIN_RATE_LIMIT_ATTEMPTS=100000`. The 100 users sign in from the one
address of the load-generator container, and NFR-07 allows 5 sign-ins per 15 minutes per
address. Sign-in is not part of the measured mix. Each target puts the backend back on the
`.env` values when it ends; if a run is interrupted, run `make perf-restore`.

`perf-ai-timeout` also runs the backend and the AI worker on the mock provider in `slow`
mode with `AI_MOCK_DELAY_SECONDS` equal to `AI_TIMEOUT_SECONDS` (60). With a longer delay the
mock fails at once, without waiting; with an equal delay the call runs until the worker's
60 s limit stops it, which is the path NFR-13 describes.

### Members of the performance seed

The seed gives every `perf_user_NNNN` member the same password: `PERF_USER_PASSWORD` when it
is set, else the default above. The password is only set when the members are created, so to
change it re-create them:

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml run --rm \
  -e PERF_USER_PASSWORD=... migrator python scripts/seed_performance.py --clean
```

Load-test users sign in as `perf_user_0001` … `perf_user_0100`. The timing scripts use
`perf_user_0190` … `perf_user_0194`, one member per AI batch, because a member may send 10
AI requests per hour.

## The request mix (Test Spec §4.2)

One Locust task per operation, named `<bucket>: <operation>`. The weights add up to 100.

| Bucket (share) | Operation | Request | Weight |
| --- | --- | --- | ---: |
| reads (60%) | home feed | `GET /feed?limit=20` | 10 |
| | profile | `GET /users/{id}` | 10 |
| | post | `GET /posts/{id}` | 10 |
| | article | `GET /articles/{id}` | 10 |
| | issue | `GET /issues/{id}` | 10 |
| | community feed | `GET /communities/{id}/posts?limit=20` | 10 |
| writes (25%) | text post | `POST /posts` | 7 |
| | comment | `POST /posts/{id}/comments` | 6 |
| | like | `PUT /posts/{id}/likes/me` | 6 |
| | follow | `PUT /users/{id}/followers/me` | 6 |
| search (15%) | keyword | `GET /search?q=…` | 8 |
| | filtered | `GET /search?q=…&type=…` (with `tag_id` for articles and issues) | 7 |

Before the users start, the locustfile signs in once and collects the IDs it requests:
the seeded members, posts from the home feed, articles, issues, approved communities and
tags. It stops with exit code 2 when the stack has no articles, issues or communities, i.e.
when the demo dataset is missing. Sign-in (`auth: sign in`) and the renewal of the 15-minute
access token with the refresh cookie (`auth: refresh`) appear in the Locust report but are not
counted in any bucket.

## Output

`make load-test` writes, under `tests/performance/reports/`:

- `load.html`: the Locust HTML report;
- `load_stats.csv`, `load_stats_history.csv`, `load_failures.csv`, `load_exceptions.csv`;
- `buckets.csv`, `buckets.json`, `buckets.md`: p50, p95, max and errors per bucket, against
  the target (a bucket meets it only if p95 is within the target and at most 1% of its
  requests failed);
- `machine.txt`: date, commit, CPU, RAM and the Docker resources.

The timing targets write `upload.*`, `ai-timeout.*` and `ai-real.*` (`.json` and a `.md`
table). Copy the tables into [RESULTS.md](RESULTS.md).

Percentiles are nearest-rank over every sample of the measured period, the method of
`backend/scripts/seed_performance.py`. Locust's own report rounds its percentiles, so its
p95 can differ slightly from `buckets.md`.

At shutdown Locust 2.48 sometimes logs `ValueError: I/O operation on closed file` from its
CSV writer. It happens after the CSV files are complete and does not change the results or
the exit code.

## Running outside Docker

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r tests/performance/requirements.txt
cd tests/performance
locust -f locustfile.py --headless --host http://localhost:8000 -u 100 -r 10 -t 10m \
  --reset-stats --csv reports/load --html reports/load.html
python timing.py --host http://localhost:8000 upload
```

The load generator then runs on the host instead of in Docker; say so in RESULTS.md.
