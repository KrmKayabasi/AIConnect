#!/usr/bin/env bash
# One-time setup of the production server (Ubuntu 24.04, x86-64 or arm64) for AI Connect.
# Run as the `ubuntu` user: bash deploy/setup-server.sh
# Safe to run again: every step checks whether it is already done.
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
	echo "setup-server: run as the ubuntu user, not root (it uses sudo)" >&2
	exit 1
fi

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"

echo "== packages"
sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -yq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq ca-certificates curl git openssl \
	iptables-persistent unattended-upgrades

echo "== firewall: open 80 and 443"
# Oracle's Ubuntu image ends the INPUT chain with a REJECT rule, so its cloud firewall alone is
# not enough there; Azure and most other images accept by default and need nothing here.
# Insert the rules just before that REJECT and save them across reboots. This runs before
# Docker is installed and saves only when it changed something, so Docker's own chains are
# never written into /etc/iptables/rules.v4.
reject_at="$(sudo iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')"
if [ -n "$reject_at" ]; then
	changed=0
	for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-p udp --dport 443"; do
		# shellcheck disable=SC2086
		if ! sudo iptables -C INPUT -m state --state NEW $rule -j ACCEPT 2>/dev/null; then
			# shellcheck disable=SC2086
			sudo iptables -I INPUT "$reject_at" -m state --state NEW $rule -j ACCEPT
			changed=1
		fi
	done
	if [ "$changed" -eq 1 ] && ! command -v docker >/dev/null; then
		sudo netfilter-persistent save >/dev/null
	elif [ "$changed" -eq 1 ]; then
		echo "setup-server: rules added for this boot; add them to /etc/iptables/rules.v4 by hand" >&2
	fi
else
	echo "setup-server: INPUT has no REJECT rule; nothing to open"
fi

echo "== docker"
if ! command -v docker >/dev/null; then
	sudo install -m 0755 -d /etc/apt/keyrings
	sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
	sudo chmod a+r /etc/apt/keyrings/docker.asc
	echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" |
		sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
	sudo apt-get update -q
	sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq docker-ce docker-ce-cli containerd.io \
		docker-buildx-plugin docker-compose-plugin
fi
sudo usermod -aG docker "$USER"
sudo systemctl enable --now docker

echo "== kernel settings for Elasticsearch"
echo "vm.max_map_count=262144" | sudo tee /etc/sysctl.d/99-elasticsearch.conf >/dev/null
sudo sysctl -q --system

echo "== swap (4 GiB, a cushion for image builds)"
if ! swapon --show | grep -q /swapfile; then
	sudo fallocate -l 4G /swapfile
	sudo chmod 600 /swapfile
	sudo mkswap /swapfile >/dev/null
	sudo swapon /swapfile
	grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "== nightly database backup (03:30 UTC)"
cron_line="30 3 * * * ${repo_dir}/deploy/backup-db.sh >>\$HOME/backups/backup.log 2>&1"
mkdir -p "$HOME/backups"
# `crontab -l` fails while the user has no crontab yet, so keep the old lines only if any.
existing="$(crontab -l 2>/dev/null | grep -v 'deploy/backup-db.sh' || true)"
printf '%s\n%s\n' "$existing" "$cron_line" | sed '/^$/d' | crontab -

echo "setup-server: done. Log out and back in once so the docker group applies."
