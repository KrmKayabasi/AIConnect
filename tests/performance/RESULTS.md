# Performance results (WBS-12.3b)

Results of the load test (TS-73, TS-74) and the timing tests (TS-75, TS-77) on the demo
setup. How to run them: [README.md](README.md). Each missed target gets a `bug` issue that
names the slowest endpoints; the issue is fixed by the author of the module it is in.

> **Status:** not run yet. The measured runs are made on the demo laptop; fill in every
> `…` below from `tests/performance/reports/` and remove this note.

## Run

| | |
| --- | --- |
| Date | … |
| Commit | … |
| Laptop | … (CPU, logical cores, RAM) |
| Docker resources | … (CPUs and memory Docker sees) |
| Stack | `make demo` (`docker-compose.demo.yml`), demo dataset + performance seed, indexed |
| Load generator | `locustio/locust:2.48.0` in Docker on the same laptop |
| Users / ramp / measured time | 100 users, 10 per second, 10 min after the ramp-up |
| Settings | Limits table (Design Spec §3); sign-in limit raised for the run only |

## TS-73, TS-74: 100 concurrent users (NFR-09, NFR-10)

From `reports/buckets.md`:

| Bucket | NFR | Requests | Errors | p50 (ms) | p95 (ms) | Target p95 (ms) | Met |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| reads | NFR-09 | … | … | … | … | ≤ 300 | … |
| writes | NFR-09 | … | … | … | … | ≤ 300 | … |
| search | NFR-10 | … | … | … | … | ≤ 500 | … |

Slowest operations (p95, from `reports/load_stats.csv`): …

## TS-75: maximum-size uploads (NFR-11)

From `reports/upload.md` (20 uploads each, client wall time including the transfer):

| Upload | Size | Uploads | Errors | p50 (s) | p95 (s) | Max (s) | Target p95 | Met |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| image | 10 MiB | … | … | … | … | … | ≤ 2 s | … |
| video | 100 MiB | … | … | … | … | … | ≤ 10 s | … |

## TS-77: AI timing (NFR-13)

**Timeout path** (mock provider, `slow`, delay = `AI_TIMEOUT_SECONDS` = 60 s), from
`reports/ai-timeout.md`:

| Run | Status | Error code | Created → final (s) | Expected | Met |
| ---: | --- | --- | ---: | --- | --- |
| 1 | … | … | … | failed, `timeout`, at 60–75 s | … |

**Real provider** (`reports/ai-real.md`), only if a key is available within the free tier
(R-10); otherwise write "not run" and the reason:

| Type | Requests | Completed | p50 (s) | p95 (s) | Max (s) | Target | Met |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| text | 10 | … | … | … | … | each ≤ 10 s | … |
| image | 5 | … | … | … | … | each ≤ 10 s | … |
| video | 2 | … | … | … | … | each ≤ 30 s | … |

Provider and model: …

## Missed targets

| Target | Result | Slowest endpoints | Issue |
| --- | --- | --- | --- |
| … | … | … | … |
