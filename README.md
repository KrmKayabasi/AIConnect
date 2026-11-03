# AI Connect

[![CI](https://github.com/KrmKayabasi/AIConnect/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/KrmKayabasi/AIConnect/actions/workflows/ci.yml?query=branch%3Amain)

AI Connect is a browser-based social media platform for people interested in artificial intelligence. Users share posts, write technical articles, discuss AI problems, and join groups. AI tools help with image/video inference and post editing.

## Features

- Accounts, profiles, and role-based access
- Posts, follows, likes, comments, and a chronological feed
- Technical articles with topics and tags
- Issues: community Q&A for AI problems
- Groups
- Search and recommendations
- AI-assisted posting (user reviews suggestions before posting)
- Real-time notifications

## Tech Stack

- **Backend:** Python, FastAPI, PostgreSQL, SQLAlchemy, Alembic, Elasticsearch, Kafka, Redis, MinIO, Docker, JWT
- **Frontend:** React, Vite, Bootstrap

## Running locally

Start the services with Docker Compose (or using `make up`):

```bash
cp .env.example .env
docker compose up -d
docker compose ps
```

Alternatively, use the Makefile shortcuts:

```bash
make up        # copy .env if missing and start all containers in background
make ps        # check container status
make down      # stop containers
make help      # list all available targets
```

Once healthy, the MinIO console is available at `http://localhost:9001` with the `media` bucket pre-created.

Stop the containers (data is kept in named Docker volumes):

```bash
docker compose down
```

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

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a branch or a pull request. It holds the branch and commit naming rules and explains the CI checks; run `make ci` before you push.
