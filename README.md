# AI Connect

[![CI](https://github.com/KrmKayabasi/AIConnect/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/KrmKayabasi/AIConnect/actions/workflows/ci.yml?query=branch%3Amain)

AI Connect is a browser-based social media platform for people interested in artificial intelligence. Users share posts, write technical articles, discuss AI problems, and join communities. AI tools help with image/video inference and post editing.

## Features

- Accounts, profiles, and role-based access
- Posts, follows, likes, comments, and a chronological feed
- Technical articles with topics and tags
- Issues: community Q&A for AI problems
- Communities with their own community admins
- Search and recommendations
- AI-assisted posting (user reviews suggestions before posting)
- Real-time notifications

## Tech Stack

- **Backend:** Python, FastAPI, PostgreSQL, SQLAlchemy, Alembic, Elasticsearch, Kafka, Redis, MinIO, Docker, JWT
- **Frontend:** React, Vite, Bootstrap

## Running locally

Use Docker Engine/Desktop with Linux containers and Docker Compose v2. On a
16 GB laptop, allow Docker about **6 GB RAM** for local infrastructure and leave
room for the OS and IDE. The first start downloads the pinned images.

Copy the example environment once; if `.env` already exists, add the new full-profile
variables from `.env.example` instead of overwriting your settings:

```bash
cp .env.example .env
```

### Core and full profiles

| Command | Long-running services |
|---|---|
| `docker compose up -d` | PostgreSQL, Redis, MinIO (3) |
| `docker compose --profile full up -d` | Core + Elasticsearch + Kafka (5) |
| `docker compose --profile app up -d --build` | Core + backend + frontend |
| `docker compose --profile full --profile app up -d --build` | All infrastructure and application services |

The backend and frontend are opt-in through `app` so everyday infrastructure use
starts only the three core services. The existing `minio-init` helper runs once
to create the media bucket and should finish with **Exited (0)**; it is not a
sixth long-running service and does not need a health check.

The `app` profile also includes a one-shot `migrator` service. It runs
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

Wait for all five long-running services to show **healthy** before testing them.
After the initial `up`, scripts can wait for just the five long-running services:

```bash
docker compose --profile full up -d --wait --wait-timeout 180 postgres redis minio elasticsearch kafka
```

Target them explicitly because Compose's global `--wait` can treat the successful
exit of the one-shot MinIO helper as a failure. Use `docker compose ps -a` to see
the completed helper too.

Once healthy, the MinIO console is available at `http://localhost:9001` with the
`media` bucket pre-created. Credentials are the values in `.env`.

### Elasticsearch health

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

### Search index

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
[the endpoint catalogue](docs/api/endpoints.md#search).
### Demo dataset (WBS-13.1a)

Set `DEMO_SEED_PASSWORD` (8–128 characters) and the three `SEED_ADMIN_*`
variables in your local `.env`. For a fictional administrator use an
`example.com` address. Run `make seed-demo` from the repository root. It applies
the migrations, prepares local storage, creates the administrator and starter
taxonomy, and finishes by rebuilding the Elasticsearch indices. It also works
on a fresh database. Rerun the same command after an interrupted seed or reindex.

The dataset has 20 members, five approved communities, one pending request,
100 posts (34 community posts, 10 generated images), 100 likes, 50 comments,
20 published articles and two private drafts. Each of the 20 issues has a
reply and a proposed solution. Seven are closed with an accepted solution.

| Sign in as | Recommendation walkthrough |
| --- | --- |
| `demo_prism` | Interest tags only. Look for image segmentation articles, issues and people with that interest. |
| `demo_orbit` | Follows only. “Who to follow” includes people followed by this member’s contacts. |
| `demo_drift` | No interests or follows. Browse recent content and popular members as a new user. |

The other accounts are `demo_lichen`, `demo_ember`, `demo_comet`, `demo_loam`,
`demo_quartz`, `demo_fern`, `demo_lumen`, `demo_dune`, `demo_moss`, `demo_cinder`,
`demo_glint`, `demo_tide`, `demo_flint`, `demo_reed`, `demo_cirrus`, `demo_shale`
and `demo_wisp`. Each has 1–3 interest tags and follows 3–6 members. All demo
member emails use `<username>@example.com`. Search for **Pixel Orchard** to find
the community and its posts, or **thin leaf boundaries** to find related articles and issues.

### Kafka topic and message round trip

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

### Memory, troubleshooting and switching profiles

The two full-profile services have **2 GiB combined container memory limits** by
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
docker compose --profile full stop elasticsearch kafka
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
make up        # core infrastructure only
make up-app    # build and start core + backend + frontend
make up-full   # build and start core + Elasticsearch + Kafka
make up-all    # build and start every service
make ps        # check container status
make down      # stop all profiles; keep volumes
make help      # list all available targets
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

Validation snapshot (3 November 2026, Docker Desktop 28.4.0 / Compose 2.39.4,
Linux containers): core had three healthy services; full had five healthy
services; Elasticsearch returned `green`; the documented Kafka round trip and
message retention after a broker restart passed. The host listener also returned
`localhost:9092` in broker metadata. Both new services enforced a 1 GiB memory
limit with no OOM kills; the five containers used approximately 1.4 GiB combined
in this small-data smoke test. Repeat the memory check on the target 16 GB laptop
with the application's actual dataset before the release demo.

## Team

| Name | Role |
|---|---|
| Kerem Kayabaş | Backend / Project Manager |
| Ali Mert Kaya | Backend / Information Coordinator |
| Oğuzhan Gündoğdu | Frontend / Quality & Test Coordinator |
| Alperen Kara | Frontend / Product Manager (Product Owner) |
| Sami Kaan Tamer | Backend / Documentation |

## Docs

See the [project charter](docs/charter_v.1.1.md) for full scope and milestones.

See the [core-screen wireframes](docs/design/wireframes.md) for editable Excalidraw sources, PNG exports and the visitor-to-follow flow.

See the [endpoint catalogue](docs/api/endpoints.md) for all nine modules and
FR-01–FR-82 traceability, alongside the [API conventions](docs/api/README.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a branch or a pull request. It holds the branch and commit naming rules and explains the CI checks; run `make ci` before you push.
