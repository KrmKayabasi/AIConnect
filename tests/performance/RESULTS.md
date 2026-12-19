# Performance results (WBS-12.3b)

Results of the load test (TS-73, TS-74) and the timing tests (TS-75, TS-77) on the demo
setup. How to run them: [README.md](README.md). Each missed target gets a `bug` issue that
names the slowest endpoints; the issue is fixed by the author of the module it is in.

## Run

| | |
| --- | --- |
| Date | 2026-12-19 (load test 16:17–16:28 UTC) |
| Commit | `67f2676` |
| Laptop | MacBook, Apple M5 (10 logical cores), 32 GiB RAM, macOS (Darwin 27.2.0, arm64) |
| Docker resources | Docker Desktop: 10 CPUs, 11.6 GiB memory |
| Stack | `make demo` (`docker-compose.demo.yml`), demo dataset + performance seed (200 members, 2,000 follows, 10,000 posts), indexed |
| Load generator | `locustio/locust:2.48.0` in Docker on the same laptop |
| Users / ramp / measured time | 100 users, 10 per second, 10 min after the ramp-up |
| Settings | Limits table (Design Spec §3); sign-in limit raised for the run only |

## TS-73, TS-74: 100 concurrent users (NFR-09, NFR-10)

From `reports/buckets.md`:

| Bucket | NFR | Requests | Errors | p50 (ms) | p95 (ms) | Target p95 (ms) | Met |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| reads | NFR-09 | 13,149 | 18 (0.14%) | 17.1 | 165.6 | ≤ 300 | yes |
| writes | NFR-09 | 5,478 | 6 (0.11%) | 17.2 | 165.2 | ≤ 300 | yes |
| search | NFR-10 | 3,220 | 3 (0.09%) | 16.0 | 147.2 | ≤ 500 | yes |

Throughput: 37 requests/s over the 10 measured minutes.

Slowest operations (p95, from `reports/load_stats.csv`): home feed 200 ms, text post 180 ms,
comment 170 ms, community feed 160 ms, issue 160 ms, post 160 ms.

**The errors and the maximum times come from the sign-in at the start.**
- All 27 bucket errors are 503 answers, given at two moments in the first 90 s of the measured period (16:18:13 and 16:18:46). Each operation's maximum, about 32 s, comes from the same moments.
- The 100 users were still signing in then: sign-in took 31 s at p50, and 16 of the 60 sign-ins counted after the stats reset failed with 503.
- After those 90 s the run had no more errors.

**Cause, from a 1-minute rerun with the backend's log and `docker stats` recorded:**
- A sign-in verifies the password with Argon2id (`time_cost=3`, `memory_cost=64 MiB`, `parallelism=4`), so each verification takes 64 MiB of memory.
- The demo backend is one Uvicorn process with a 512 MiB limit. A few sign-ins at the same time brought it to 410 MiB, and the container went into swap.
- The backend then completed no request for 28 s. Afterwards the waiting requests ended together after about 30.5 s each, some with 503 from the 2 s Redis timeout.
- 100 sign-ins at once (a separate probe) got the backend OOM-killed and restarted (`docker events`: `oom`, `die`, `start`).

Sign-in is not part of the measured mix, and every bucket met its target. The finding is
reported as its own issue (see Missed targets).

## TS-75: maximum-size uploads (NFR-11)

From `reports/upload.md` (20 uploads each, client wall time including the transfer):

| Upload | Size | Uploads | Errors | p50 (s) | p95 (s) | Max (s) | Target p95 | Met |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| image | 10 MiB | 20 | 0 | 0.07 | 0.16 | 0.22 | ≤ 2 s | yes |
| video | 100 MiB | 20 | 0 | 0.69 | 1.36 | 2.36 | ≤ 10 s | yes |

The client and the stack run on the same laptop, so the transfer does not cross a real
network; over a network the times are higher.

## TS-77: AI timing (NFR-13)

**Timeout path** (mock provider, `slow`, delay = `AI_TIMEOUT_SECONDS` = 60 s), from
`reports/ai-timeout.md`:

| Run | Status | Error code | Created → final (s) | Expected | Met |
| ---: | --- | --- | ---: | --- | --- |
| 1 | failed | timeout | 60.57 | failed, `timeout`, at 60–75 s | yes |

**Real provider:** not run. No provider key was available within the free tier (R-10): the
`AI_*_API_KEY` values in `.env` are placeholders. Run `make perf-ai-real` when a key is
available and add the table here.

## Missed targets

No target of NFR-09, NFR-10, NFR-11 or the NFR-13 timeout path was missed.

| Finding | Result | Endpoint | Issue |
| --- | --- | --- | --- |
| Concurrent sign-ins exhaust the demo backend's memory | 64 MiB per Argon2 verification against a 512 MiB limit: swap stall of 28 s and 503s; OOM kill with 100 sign-ins at once | `POST /auth/login` | … |
