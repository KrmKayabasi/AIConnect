# Docker Compose setup guide

Use Docker Engine/Desktop with Linux containers and Docker Compose v2. On a
16 GB laptop, allow Docker about **6 GB RAM** for local infrastructure and leave
room for the OS and IDE. The first start downloads the pinned images.

Copy the example environment once; if `.env` already exists, add the new full-profile
variables from `.env.example` instead of overwriting your settings:

```bash
cp .env.example .env
```

## Run the demo

Start the full production-like stack with one command (`NFR-30`):

```bash
make demo
```

On a clean clone without edits to `.env`, `make demo` creates `.env` from `.env.example`,
builds the production images (frontend nginx serving the static Vite bundle with
[security headers](../frontend/nginx/security-headers.conf) and backend uvicorn without
`--reload` or source mounts), waits until every service is healthy, applies migrations,
runs `seed.py` and `seed_demo.py`, rebuilds the Elasticsearch indices, and prints all local
URLs and demo usernames. When `SEED_ADMIN_PASSWORD` or `DEMO_SEED_PASSWORD` are still unset
or placeholders in `.env`, `make demo` injects disposable local demo defaults
(`demo-admin-pass` and `demo-member-pass`); if you set your own values in `.env`, those
configured credentials are kept instead.

- **AI provider:** Defaults to `AI_PROVIDER=mock` so the demo runs offline without an
  API key. To test a live model in the demo, set `AI_PROVIDER` and its matching key (for
  example `AI_OPENAI_API_KEY`, `AI_ANTHROPIC_API_KEY`, or `AI_GOOGLE_API_KEY`) in `.env`
  before running `make demo`.
- **16 GB laptop budget:** [docker-compose.demo.yml](../docker-compose.demo.yml) enables
  every `app` and `full` service with restart policies, health checks, and container
  memory limits summing to **4.75 GiB** across the 10 long-running services.
- **Stop or reset:** Run `make demo-down` to stop the demo stack while keeping volumes, or
  `make demo-reset` (prompts for confirmation) to remove all containers and volumes.
- **Without Make:** Validate or inspect the merged Compose setup with:

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml --env-file .env.example config
```

## Start the application (development)

From the repository root, choose local values for `JWT_SECRET_KEY` (at least 32 random
bytes), `SEED_ADMIN_PASSWORD` and `DEMO_SEED_PASSWORD`. Keep the example administrator
username and email or set your own. The default `AI_PROVIDER=mock` works without a provider key.

```bash
make up
make migrate
make seed
make up-all
make seed-demo
```

Open [the app](http://localhost:3000) and sign in as `demo_orbit` with the demo password.
Check [readiness](http://localhost:8000/health) and [Swagger UI](http://localhost:8000/docs).
For a smaller setup, run `make up-app` after `make seed` and register a new account.
See the [demo accounts](../README.md#demo-accounts) for the three recommendation journeys.

## Core and full profiles

| Command | Long-running services |
|---|---|
| `docker compose up -d` | PostgreSQL, Redis, MinIO (3) |
| `docker compose --profile full up -d` | Core + Elasticsearch, Kafka, AI worker, event relay and search indexer |
| `docker compose --profile app up -d --build` | Core + backend + frontend |
| `docker compose --profile full --profile app up -d --build` | All infrastructure and application services |

The backend and frontend are opt-in through `app` so everyday infrastructure use
starts only the three core services. The existing `minio-init` helper runs once
to create the media bucket and should finish with **Exited (0)**; it is not a
long-running service and does not need a health check.

Both `app` and `full` include a one-shot `migrator` service. It runs
`alembic upgrade head` and must finish with **Exited (0)** before the backend
starts, so a failing migration stops the backend instead of crash-looping it.
Run migrations on their own with `make migrate` (no running backend needed).

Start the core stack and inspect it:

```bash
docker compose up -d
docker compose ps
```

Enable search and event infrastructure when needed (R-08 in the Project Plan):

```bash
docker compose --profile full up -d
docker compose --profile full ps
```

Check the five infrastructure services and the three long-running workers. A successful `kafka-init` exits with code 0 after creating the topics.
After the initial `up`, scripts can wait for just the five infrastructure services:

```bash
docker compose --profile full up -d --wait --wait-timeout 180 postgres redis minio elasticsearch kafka
```

Target them explicitly because Compose's global `--wait` can treat the successful
exit of the one-shot MinIO helper as a failure. Use `docker compose ps -a` to see
the completed helper too.

Once healthy, the MinIO console is available at `http://localhost:9001` with the
`media` bucket pre-created. Credentials are the values in `.env`.

## Elasticsearch health

```bash
curl --fail http://localhost:9200/_cluster/health
```

The response's `status` should be `green` or `yellow`. Yellow is expected if an
index requests a replica: a single node cannot hold its own replica. The health
check waits for at least yellow, rather than accepting an HTTP response from an
unready/red cluster. In Windows PowerShell, use `curl.exe` instead of the `curl`
alias. If `ELASTICSEARCH_PORT` is changed in `.env`, use that host port here.

Elasticsearch uses a 512 MB JVM heap and a 1 GiB container memory limit by default.
Machine learning is disabled. HTTP security is disabled for this local setup;
the published Elasticsearch port is bound to `127.0.0.1`.

## Search index

The `full` profile also starts `search-indexer`, which consumes `content.events` and
keeps five indices (`aiconnect-posts`, `-articles`, `-issues`, `-communities`,
`-users`) in step with the database. It creates missing indices on start-up. Content
that existed before the indexer ran, or that was added by `make seed`, needs one
rebuild:

```bash
make search-reindex
```

The rebuild keeps search online and also repairs any event the indexer skipped (it
logs those with their `event_id`). It retries a brief Elasticsearch outage a few times;
if the run still stops, run it again. An entity deleted while the rebuild is running can
stay searchable until the next rebuild; pause `search-indexer` during the run if that
matters. After a mapping change, run
`docker compose --profile full run --rm search-indexer python -m app.modules.search.reindex --recreate`.
`backend/scripts/search_latency.py` measures the time from a write to the document
being searchable (NFR-12).

`GET /api/v1/search?q=...` (members only) searches the five indices. While
Elasticsearch is down, for example with only the core and app profiles running, it
returns `503 service_unavailable` and everything else keeps working; `/health` shows
`"elasticsearch": "down"`. The `SEARCH_*` limits in `.env.example` (keyword length,
result window, timeout, highlight size) are described in
[the endpoint catalogue](api/endpoints.md#search).
## Kafka topic and message round trip

Kafka runs one combined broker/controller in **KRaft** mode; no ZooKeeper is
started. The following commands use the tools already included in the Kafka
image, so no Kafka installation is needed on the host.

Create a test topic (safe to repeat):

```bash
docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --create --if-not-exists --topic aiconnect-smoke --partitions 1 --replication-factor 1
```

Publish a test message, then read it back. `-T` keeps stdin usable for the pipe;
these commands work from Bash or PowerShell:

```bash
echo "AI Connect full profile OK" | docker compose exec -T kafka /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server kafka:9092 --topic aiconnect-smoke --producer-property acks=all
docker compose exec -T kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:9092 --topic aiconnect-smoke --from-beginning --max-messages 1 --timeout-ms 10000
```

Expected message: `AI Connect full profile OK` (the consumer may also print
`Processed a total of 1 messages`). Keep the topic for repeat smoke checks.

| Client location | Elasticsearch URL | Kafka bootstrap server |
|---|---|---|
| Host machine | `http://localhost:9200` | `localhost:9092` |
| Compose network | `http://elasticsearch:9200` | `kafka:9092` |

Kafka has separate internal and external listeners, so metadata is reachable
from both locations. `KAFKA_PORT` changes the published port **and** the external
advertised listener; the internal listener stays at `kafka:9092`. Only the external
listener is published, on `127.0.0.1`; the controller port is not published.

Kafka's JVM heap is 512 MB with a 1 GiB container memory limit. Internal topics use
replication factor one and one partition for the local single-node setup. Named
volumes preserve Kafka logs/metadata and Elasticsearch indices across restarts.
Keep `KAFKA_CLUSTER_ID` unchanged while reusing its data volume.

## Memory, troubleshooting and switching profiles

Elasticsearch and Kafka have **2 GiB combined container memory limits** by
default. Their heaps are deliberately smaller than their limits, leaving room for
native memory, page cache and admin tools. These are development settings for
small datasets, not a production sizing target. Heap and memory-limit variables
are documented in `.env.example`; keep each heap at most half its container limit.

Inspect current memory consumption and logs:

```bash
docker compose stats --no-stream
docker compose logs --tail 100 elasticsearch kafka
```

If Elasticsearch reports a low `vm.max_map_count`, check it on the Linux Docker
host and follow [Elastic's host configuration instructions](https://www.elastic.co/docs/deploy-manage/deploy/self-managed/vm-max-map-count).
For native Linux, the temporary setting is `sudo sysctl -w vm.max_map_count=1048576`.
With Docker Desktop/WSL2, configure the Docker VM, not an unrelated WSL distribution;
see [Elastic's Docker platform guidance](https://www.elastic.co/docs/deploy-manage/deploy/self-managed/install-elasticsearch-docker-prod#_windows_with_docker_desktop_wsl_2_backend).
If a service exits with code 137 or shows `OOMKilled`, check Docker's memory
allocation and the configured heap/limit. A port-already-in-use error can be fixed
by changing the corresponding host port in `.env`.

Running core `up` after full `up` does **not** stop containers that are already
running. Release the extra memory explicitly:

```bash
docker compose --profile full stop ai-worker event-relay search-indexer elasticsearch kafka
docker compose up -d
```

Stop and remove the whole stack, including any active app profile, while keeping data:

```bash
docker compose --profile "*" down
```

Do not add `-v` unless you intend to delete the databases, media, search indices
and Kafka messages stored in this project's volumes.

Makefile shortcuts remain available:

```bash
make demo        # build, start, migrate and seed the production-like demo stack
make demo-down   # stop the demo stack; keep volumes
make demo-reset  # confirm and delete all demo containers and volumes
make up          # core infrastructure only
make up-app      # build and start core + backend + frontend (dev mode)
make up-full     # build and start core + Elasticsearch, Kafka and workers
make up-all      # build and start every service (dev mode)
make ps          # check container status
make down        # stop all dev profiles; keep volumes
make help        # list all available targets
```

Validate Compose/profile configuration without starting containers:

```bash
python -m unittest discover -s tests/integration -p 'test_compose_profiles.py' -v
```

The checks use `.env.example`, require Docker Compose v2 but no running Docker
daemon, and cover default/full/app service selection, memory bounds, health
checks, listener addresses and overrides. The topic round trip above verifies
the live broker separately. Profile behavior follows the
[Docker Compose profile rules](https://docs.docker.com/compose/how-tos/profiles/);
Kafka listener configuration follows the
[Docker Kafka guide](https://docs.docker.com/guides/kafka/).

## Tests and browser checks

Start the app with `make up-app`. Install the frontend dependencies on the host using
Node.js from [the version file](../frontend/.nvmrc) and npm. The backend runs pytest
inside the container. The frontend runs Vitest on the host.

```bash
npm --prefix frontend ci
make test
```

The backend suite uses a separate PostgreSQL test database and clears Redis test
database 15. Keep that database reserved for tests. See [test layout](../tests/README.md).

The Playwright target `make e2e` is planned for WBS-12.2. Check `make help` for
availability in your checkout. Until it lands, use this browser smoke check after
`make up-all` and `make seed-demo`:

1. Sign in as `demo_orbit`. Open a profile from the feed and check its follow state.
2. Open **Communities** and choose **Pixel Orchard**. Join if needed, publish a short
   post and verify it appears in the community feed.
3. Open **Issues** and filter by closed status. Verify that the accepted solution is
   visible and new replies are disabled.
4. In [Swagger UI](http://localhost:8000/docs), follow the [search walkthrough](user-guide.md#search)
   and verify that `thin leaf boundaries` returns results.

If a command fails, inspect `docker compose --profile "*" ps -a` and
`docker compose logs --tail 100 migrator backend`. A failed migration blocks the
backend. Correct the reported configuration or database error and rerun `make migrate`.
If seed credentials are rejected, replace the placeholders in `.env`. Changing the
seed password later does not reset existing accounts.
