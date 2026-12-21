#!/usr/bin/env bash
# The only command the GitHub Actions deploy key may run on the server (WBS-13.1b).
# authorized_keys pins the key to this script:
#   restrict,command="/home/ubuntu/aiconnect/deploy/ci-entry.sh" ssh-ed25519 AAAA... aiconnect-deploy
# The workflow sends the commit to deploy as the SSH command, e.g. `ssh ubuntu@host <sha>`.
# This script checks out that commit of the prod branch, then runs its own deploy.sh.
set -euo pipefail

sha="${SSH_ORIGINAL_COMMAND:-}"
if ! [[ "$sha" =~ ^[0-9a-f]{40}$ ]]; then
	echo "ci-entry: expected a 40-character commit SHA, got '${sha}'" >&2
	exit 2
fi

cd "$(dirname "$0")/.."
git fetch --quiet --prune origin prod
if ! git merge-base --is-ancestor "$sha" origin/prod; then
	echo "ci-entry: ${sha} is not on origin/prod" >&2
	exit 2
fi
git checkout --quiet --detach "$sha"
exec ./deploy/deploy.sh
