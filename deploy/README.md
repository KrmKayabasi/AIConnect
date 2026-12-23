# Production deployment (WBS-13.1b)

AI Connect runs on one Hetzner Cloud server with 2 vCPUs and 4 GB RAM (e.g. CX23 or
CPX22) and Ubuntu 24.04. The whole Compose stack runs on it, behind Caddy; it uses about
2 GiB, and a 4 GiB swap file absorbs the image builds of a deploy. Every push to the `prod` branch deploys
automatically after CI passes. The scripts work on any Ubuntu 24.04 server, x86-64 or arm64.

```
Internet ──80/443──▶ Caddy (TLS, Let's Encrypt)
                      ├─ APP_DOMAIN/api/*, /health, /ping ─▶ backend:8000
                      ├─ APP_DOMAIN/*                    ─▶ frontend:3000 (nginx, the React build)
                      └─ MEDIA_DOMAIN                     ─▶ minio:9000 (presigned media links)
                     Postgres, Redis, Kafka, Elasticsearch and the workers have no public port.
```

| File | Purpose |
| --- | --- |
| `docker-compose.prod.yml` | Overlay on `docker-compose.yml` + `docker-compose.demo.yml`: Caddy, no host ports, proxy headers, memory limits, log rotation |
| `deploy/Caddyfile` | Routes and TLS for `APP_DOMAIN` and `MEDIA_DOMAIN` |
| `deploy/setup-server.sh` | One-time server setup: packages, Docker, firewall, `vm.max_map_count`, swap, nightly backup |
| `deploy/init-env.sh` | Writes the server's `.env` with production values and fresh secrets |
| `deploy/deploy.sh` | Builds and starts the stack from the checked-out commit, then checks `/health` |
| `deploy/ci-entry.sh` | The only command the CI deploy key may run: checks out a `prod` commit and runs `deploy.sh` |
| `deploy/backup-db.sh` | `pg_dump` to `~/backups`, keeps 7 (cron at 03:30 UTC) |
| `.github/workflows/deploy.yml` | On push to `prod`: CI, then deploy over SSH, then a check of the live site |

## Releasing

Changes reach production through `prod`; `main` stays the integration branch.

```bash
git switch prod && git pull
git merge --ff-only origin/main   # or open a PR from main into prod
git push                          # Actions: CI → deploy → live check
```

The Actions tab shows the run. A failed CI deploys nothing; a failed deploy leaves the
previous containers of the services that did not start, and the log of the `deploy` job
names the step. To redeploy without CI (a commit that already passed), run the **Deploy**
workflow by hand on `prod` with *skip_ci*.

## First-time setup

Done once; the server and secrets already exist after it.

1. **Server.** In the Hetzner Cloud console, add a server: Ubuntu 24.04, a type with at
   least 4 GB RAM, public IPv4, your SSH key, and a firewall that allows TCP 22, 80 and 443
   (and UDP 443). Hetzner logs in as `root`: create the `ubuntu` user with sudo and the same
   SSH key, then turn off root login (`PermitRootLogin no`).
2. **Domain.** Point a DuckDNS name (e.g. `aiconnect.duckdns.org`) at the server's IP.
   `media.<name>.duckdns.org` resolves to the same IP without further set-up.
3. **Repository on the server.** Create a read-only deploy key on the server and add it to
   the repository (Settings → Deploy keys), then clone:
   ```bash
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/github_deploy -C aiconnect-server
   printf 'Host github.com\n  IdentityFile ~/.ssh/github_deploy\n' >> ~/.ssh/config
   git clone -b prod git@github.com:KrmKayabasi/AIConnect.git ~/aiconnect
   ```
4. **Packages and firewall:** `bash ~/aiconnect/deploy/setup-server.sh`, then log out and in.
5. **Settings:** `~/aiconnect/deploy/init-env.sh aiconnect.duckdns.org media.aiconnect.duckdns.org`.
   For a real AI provider, set `AI_PROVIDER` and its key in `~/aiconnect/.env` afterwards.
6. **First start and data:**
   ```bash
   cd ~/aiconnect && ./deploy/deploy.sh
   C="docker compose -f docker-compose.yml -f docker-compose.demo.yml -f docker-compose.prod.yml"
   $C run --rm migrator python scripts/seed.py         # the administrator
   $C run --rm migrator python scripts/seed_demo.py    # the demo dataset (optional)
   $C run --rm search-indexer python -m app.modules.search.reindex
   ```
   The administrator and demo passwords are `SEED_ADMIN_PASSWORD` and `DEMO_SEED_PASSWORD`
   in `~/aiconnect/.env`.
7. **CI deploy key.** Create a key pair for GitHub Actions, allow it to run only
   `ci-entry.sh`, and store it as repository secrets:
   ```bash
   # on your computer
   ssh-keygen -t ed25519 -N "" -f aiconnect_ci -C aiconnect-ci
   # on the server, one line in ~/.ssh/authorized_keys:
   restrict,command="/home/ubuntu/aiconnect/deploy/ci-entry.sh" ssh-ed25519 AAAA... aiconnect-ci
   # back on your computer
   gh secret set PROD_SSH_KEY < aiconnect_ci
   gh secret set PROD_SSH_HOST --body <server ip>
   gh secret set PROD_SSH_USER --body ubuntu
   gh secret set PROD_SSH_KNOWN_HOSTS --body "$(ssh-keyscan -t ed25519 <server ip>)"
   gh variable set PROD_APP_DOMAIN --body aiconnect.duckdns.org
   rm aiconnect_ci aiconnect_ci.pub
   ```

## Operating

On the server, from `~/aiconnect`, with
`C="docker compose -f docker-compose.yml -f docker-compose.demo.yml -f docker-compose.prod.yml"`:

| Task | Command |
| --- | --- |
| Status | `$C ps` |
| Logs | `$C logs -f --tail 100 backend` |
| Restart one service | `$C restart backend` |
| Back up now | `./deploy/backup-db.sh` |
| Restore a backup | `gunzip -c ~/backups/<file> \| $C exec -T postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'` (into an empty database) |
| Rebuild the search indices | `$C run --rm search-indexer python -m app.modules.search.reindex` |

Never run `docker compose down -v` on the server: `-v` deletes the database, media and
certificate volumes.
