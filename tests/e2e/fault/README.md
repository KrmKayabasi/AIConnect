# Fault injection and automatic restarts

[WBS-12.2d · #179](https://github.com/KrmKayabasi/AIConnect/issues/179) covers NFR-21–23. Run this suite manually on a local Docker engine, outside CI and after any load test has finished.

## Run

Use Bash, GNU Make, Docker Compose with the [demo overlay](../../../docker-compose.demo.yml), Node and npm. Free the demo ports first. The runner builds a separate **`aic-fault`** project using `.env.example`, seeds the E2E administrator and starter taxonomy, and creates disposable accounts and content. It uses the mock AI provider and raises the login limit as in `make e2e`. Keep the same E2E administrator credentials across runs.

```sh
make fault-test
```

For a targeted rerun, set `FAULT_SUITE=outages` or `FAULT_SUITE=restarts` on the make command. Use `E2E_SKIP_INSTALL=1` only with the E2E dependencies and Chromium already installed. The ordinary Playwright configuration runs no fault cases.

The runner prints a Markdown table, exits nonzero on a failed check and keeps each case's Playwright artifacts under `tests/e2e/test-results/fault-*`. A failed assertion does not skip the remaining cases. The runner restores the affected container before continuing and stops the run if recovery fails. After an interruption, rerun the target to restore the project or shut it down with the following command. This preserves the test volumes.

```sh
docker compose -p aic-fault --env-file .env.example -f docker-compose.yml -f docker-compose.demo.yml down
```

## What counts as recovery

- **NFR-21** — Kill each long-running demo container with `docker kill`. Require a changed start timestamp on the same container and a healthy Docker check within `FAULT_RESTART_WAIT_SECONDS` (default 60). A manual start after timeout counts as a failure. The migrator and the two initialization jobs are one-shot containers.
- **NFR-22** — Run only Chromium J1–J5 (`@core`) during each outage. Check the search fallback and Retry. Create a unique post while Kafka is down and look for its exact ID within 60 seconds of broker health, without a reindex. Test the failing mock and the stopped AI worker separately so the mock actually executes. Check both the message and the original draft.
- **NFR-23** — Publish text and attempt an image upload without MinIO. Confirm a working refresh cookie before stopping Redis, then check refresh and interactive login. Stop PostgreSQL during an authenticated session and open the articles page.

## Results

Docker Engine 28.4.0 on Docker Desktop, Chromium, demo images built from `8b974b4`. The healthy baseline passed J1–J5. An earlier exploratory J5 run reported transient contrast on the Leave button (3.89:1). The accessibility assertion remains enabled.

| Case | Result | Date (UTC) |
| --- | --- | --- |
| NFR-22 · Elasticsearch | PASS — J1–J5, Search unavailable and Retry | 2026-12-20 |
| NFR-22 · Kafka | PASS — J1–J5, exact post found 129 ms after the healthy probe | 2026-12-20 |
| NFR-22 · Failing AI mock | FAIL — J1–J5 passed. Draft retained, but the failed request said “The AI service is currently unavailable. Please try again later.” | 2026-12-20 |
| NFR-22 · Stopped AI worker | FAIL — J1–J5 passed. Draft retained, request stayed Pending without the required warning for 30 s | 2026-12-20 |
| NFR-23 · MinIO | PASS on rerun — text published, image upload returned 503 with Upload failed | 2026-12-20 |
| NFR-23 · Redis | PASS — valid refresh and sign-in refused with 503 and messages | 2026-12-20 |
| NFR-23 · PostgreSQL | FAIL — opening /articles returned the signed-in user to Welcome back instead of the unavailable page | 2026-12-20 |
| NFR-21 · postgres | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · redis | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · minio | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · elasticsearch | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · kafka | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · backend | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · ai-worker | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · event-relay | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · search-indexer | FAIL — manual recovery after 60 s | 2026-12-20 |
| NFR-21 · frontend | FAIL — manual recovery after 60 s | 2026-12-20 |

The required AI message is “AI is unavailable. Your draft is kept.” Both submissions returned 201. The first MinIO attempt hit Playwright's 15 s response timeout during SDK retries. The isolated rerun allowed 60 s for the response and completed in 31.1 s.

All ten containers stayed stopped after the explicit Docker kill with the demo's `unless-stopped` policy. Each became healthy after manual recovery. This result covers the specified Docker command only. A process exiting internally can trigger different restart behaviour.
