# AI Connect

AI Connect is a social platform for people building AI systems. Members can follow
people, share posts with images or video, publish articles, discuss issues and run
communities. Search, personalized recommendations and reviewed AI suggestions are
available through the API.

## Quick start

Use Docker Desktop or Docker Engine with Linux containers, Docker Compose v2,
GNU Make and a POSIX shell (WSL on Windows). On a 16 GB laptop, start with about
6 GB allocated to Docker (`docker-compose.demo.yml` caps the 10 long-running demo
services at **4.75 GiB** combined). Run these commands from the repository root.

### One-command demo (`make demo`)

```bash
make demo
```

`make demo` creates `.env` if missing, builds production images (nginx serving the static
frontend with security headers + backend without `--reload` or source mounts), waits for
all services to report healthy, runs migrations, seeds the admin/taxonomy and demo
dataset, rebuilds Elasticsearch, and prints the local URLs and demo usernames. It keeps
`AI_PROVIDER=mock` unless you configure a provider and API key in `.env`. Stop with
`make demo-down` (keeps data) or wipe volumes with `make demo-reset`.

Open [AI Connect](http://localhost:3000) and sign in as `demo_orbit` (default clean-clone
password printed at the end of `make demo`). Other local tools include
[Swagger UI](http://localhost:8000/docs), [API health](http://localhost:8000/health) and
[MinIO](http://localhost:9001).

### Everyday development

1. Run `make env` to create `.env` from [the example](.env.example).
2. Set a random `JWT_SECRET_KEY` of at least 32 bytes and separate local passwords
   for `SEED_ADMIN_PASSWORD` and `DEMO_SEED_PASSWORD` (8-128 characters). Keep
   `AI_PROVIDER=mock` to use AI suggestions without an external key.
3. Start the core services, apply migrations and create the administrator and taxonomy.

```bash
make up
make migrate
make seed
```

4. Choose the services you need (`make up-all` + `make seed-demo` runs dev servers with live reload).

| Goal | Command | What starts |
| --- | --- | --- |
| Full demo (production build) | `make demo` | Nginx frontend, uvicorn backend, workers, search & seeded data |
| Core only (default) | `make up` | PostgreSQL, Redis and MinIO |
| Everyday web development | `make up-app` | Core, FastAPI (`--reload`) and Vite dev server |
| Full infrastructure | `make up-full` | Core, Elasticsearch, Kafka and workers |
| All dev services | `make up-all` | Both `app` and `full` profiles |

Run `make search-reindex` separately after importing other data. Check
`docker compose --profile "*" ps -a` for service status. Use `make down` to stop the dev
stack and keep the data.

## Demo accounts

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

## Team

Roles follow [Project Plan §4.1](docs/project_plan_v1.1.md#41-team-structure-and-member-roles).

| Member | Development role | Management role |
| --- | --- | --- |
| Kerem Kayabaş | Backend Developer | Project Manager |
| Alperen Kara | Full-stack Developer | Product Owner |
| Ali Mert Kaya | Full-stack Developer | Information Coordinator |
| Oğuzhan Gündoğdu | Frontend Developer | Quality & Test Coordinator |
| Sami Kaan Tamer | Full-stack Developer | Documentation Lead |

## Documentation

| Area | Documents |
| --- | --- |
| Getting started | [Setup and troubleshooting](docs/setup-guide.md) · [User guide](docs/user-guide.md) |
| API | [Reference](docs/api/reference.md) · [OpenAPI JSON](docs/api/openapi.json) · [Endpoint catalogue](docs/api/endpoints.md) · [Conventions](docs/api/README.md) |
| Planning | [Charter v1.1](docs/charter_v1.1.md) · [Project Plan v1.1](docs/project_plan_v1.1.md) · [Original charter](docs/charter_v1.0.md) · [Original plan](docs/project_plan_v1.0.md) |
| Requirements | [Requirements Specification](docs/requirement_spec_v1.0.md) · [Requirements Analysis](docs/requirements_analysis_v1.0.md) |
| Course drafts on their document branches | [Design Specification](https://github.com/KrmKayabasi/AIConnect/blob/docs/design-spec/docs/design_spec.md) · [Test Specification](https://github.com/KrmKayabasi/AIConnect/blob/docs/test-spec/docs/TestSpec.md) |
| Design | [Design system](docs/design/design-system.md) · [Wireframes](docs/design/wireframes.md) · [Database diagram](docs/design/ERD.md) |
| Development | [Contributing](CONTRIBUTING.md) · [Test suites](tests/README.md) · [Module boundaries](backend/app/modules/README.md) |
