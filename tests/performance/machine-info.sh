#!/bin/sh
# Print the date, commit and machine of a performance run for RESULTS.md (WBS-12.3b).
# Usage: sh tests/performance/machine-info.sh <load-generator image>
# Works on Linux and macOS hosts; a value that cannot be read is printed as "unknown".

value() { [ -n "$1" ] && printf '%s' "$1" || printf 'unknown'; }

cpu="$(lscpu 2>/dev/null | sed -n 's/^Model name:[[:space:]]*//p' | head -n 1)"
[ -n "$cpu" ] || cpu="$(sysctl -n machdep.cpu.brand_string 2>/dev/null)"
cores="$(getconf _NPROCESSORS_ONLN 2>/dev/null)"
mem_kib="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null)"
if [ -n "$mem_kib" ]; then
	memory="$((mem_kib / 1024 / 1024)) GiB"
else
	mem_bytes="$(sysctl -n hw.memsize 2>/dev/null)"
	[ -n "$mem_bytes" ] && memory="$((mem_bytes / 1024 / 1024 / 1024)) GiB"
fi
docker_info="$(docker info --format '{{.NCPU}} CPUs, {{.MemTotal}} bytes' 2>/dev/null)"

echo "date (UTC):     $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "commit:         $(value "$(git rev-parse --short HEAD 2>/dev/null)")"
echo "host OS:        $(value "$(uname -srm 2>/dev/null)")"
echo "CPU:            $(value "$cpu") ($(value "$cores") logical cores)"
echo "RAM:            $(value "$memory")"
echo "Docker sees:    $(value "$docker_info")"
echo "load generator: ${1:-locust} in Docker on this same machine"
