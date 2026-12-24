"""Upload and AI timing tests (WBS-12.3b): TS-75 (NFR-11) and TS-77 (NFR-13).

    python timing.py upload     --host http://backend:8000
    python timing.py ai-timeout --host http://backend:8000
    python timing.py ai-real    --host http://backend:8000 [--video clip.mp4]

`upload` posts a maximum-size image and a maximum-size video 20 times each to
`POST /api/v1/media` and compares the p95 with 2 s and 10 s (NFR-11). The time is the
client's wall time for the whole request, transfer included. Each upload is deleted again
right after it is timed.

`ai-timeout` needs the AI worker on the mock provider in `slow` mode with a delay equal to
`AI_TIMEOUT_SECONDS` (`make perf-ai-timeout` sets this up). It sends post-draft requests and
checks that each one ends *failed* with `error_code=timeout` about 60 s after it was created.

`ai-real` needs a real provider and key in `.env` (R-10: only within the free tier). It sends
10 text and 5 image requests, and 2 video requests when `--video` names an MP4 of at most
`AI_VIDEO_MAX_BYTES`, and compares each time with 10 s (text, image) and 30 s (video).

The scripts sign in as members of the performance seed, one member per AI batch because of
the per-member AI request limit (10 per hour). Only the standard library and `requests` are
needed; both are in the Locust image `make` runs them in. Results are printed as Markdown
tables and saved under `--output` (default `reports/`).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import struct
import sys
import time
import zlib
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import requests

API = "/api/v1"
PASSWORD = os.environ.get("PERF_USER_PASSWORD", "") or "Perf_test_password_123"
USER_PREFIX = os.environ.get("PERF_USER_PREFIX", "perf_user_")

# Limits table (Design Spec §3): MEDIA_IMAGE_MAX_BYTES, MEDIA_VIDEO_MAX_BYTES, AI_TIMEOUT_SECONDS.
IMAGE_MAX_BYTES = 10 * 1024 * 1024
VIDEO_MAX_BYTES = 100 * 1024 * 1024
AI_TIMEOUT_SECONDS = 60.0

# NFR targets in seconds.
UPLOAD_TARGETS = {"image": 2.0, "video": 10.0}
AI_TARGETS = {"text": 10.0, "image": 10.0, "video": 30.0}

# Members of the performance seed used by each script, away from the low numbers the
# load test signs in as. One member per AI batch keeps each under the 10-per-hour cap.
MEMBERS = {
    "upload": 190,
    "ai-timeout": 191,
    "ai-text": 192,
    "ai-image": 193,
    "ai-video": 194,
}

FINAL_AI_STATES = {"completed", "failed", "cancelled"}


# ------------------------------------------------------------------ helpers


def percentile(values: list[float], pct: float) -> float:
    """Nearest-rank percentile (the method of `seed_performance.py` and the locustfile)."""
    if not values:
        return 0.0
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, math.ceil(pct / 100.0 * len(ordered)) - 1))
    return ordered[index]


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class Client:
    """A signed-in member of the performance seed."""

    def __init__(self, host: str, member: int) -> None:
        self.base = host.rstrip("/") + API
        self.session = requests.Session()
        self.username = f"{USER_PREFIX}{member:04d}"
        response = self.session.post(
            f"{self.base}/auth/login",
            json={"identifier": self.username, "password": PASSWORD},
            timeout=30,
        )
        if response.status_code != 200:
            raise SystemExit(
                f"Sign-in as {self.username} failed ({response.status_code}): "
                f"{response.text[:200]}\nSeed the performance members with the same "
                "PERF_USER_PASSWORD (seed_performance.py --clean)."
            )
        token = response.json()["access_token"]
        self.session.headers["Authorization"] = f"Bearer {token}"

    def request(self, method: str, path: str, **kwargs: Any) -> requests.Response:
        kwargs.setdefault("timeout", 120)
        return self.session.request(method, f"{self.base}{path}", **kwargs)

    def upload(self, filename: str, content: bytes, content_type: str) -> dict[str, Any]:
        response = self.request(
            "POST", "/media", files={"file": (filename, content, content_type)}, timeout=300
        )
        if response.status_code != 201:
            raise RuntimeError(f"upload returned {response.status_code}: {response.text[:200]}")
        return response.json()

    def acknowledge_ai_notice(self) -> None:
        response = self.request("PUT", "/users/me/ai-notice", json={"acknowledged": True})
        response.raise_for_status()

    def create_ai_request(self, payload: dict[str, Any]) -> dict[str, Any]:
        response = self.request("POST", "/ai/requests", json=payload)
        if response.status_code != 201:
            raise RuntimeError(f"AI request returned {response.status_code}: {response.text[:200]}")
        return response.json()

    def wait_for_ai_request(self, request_id: str, deadline_seconds: float) -> dict[str, Any]:
        """Poll the request every second until it reaches a final state or the deadline."""
        stop_at = time.monotonic() + deadline_seconds
        while True:
            response = self.request("GET", f"/ai/requests/{request_id}")
            response.raise_for_status()
            body = response.json()
            if body["status"] in FINAL_AI_STATES or time.monotonic() >= stop_at:
                return body
            time.sleep(1.0)

    def close(self) -> None:
        self.request("POST", "/auth/logout", timeout=30)
        self.session.close()


def _png(width: int, height: int, rows: bytes, level: int = 1) -> bytes:
    """An RGB PNG of the given rows, each starting with its filter byte."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows, level))
        + chunk(b"IEND", b"")
    )


def max_size_image(size: int) -> bytes:
    """A real PNG of `size` bytes: the server decodes an image to store it as WebP.

    Noise does not compress, so the pixels fill the file; bytes after the end are ignored.
    """
    edge = math.isqrt(size // 3) - 16
    png = _png(edge, edge, b"".join(b"\x00" + os.urandom(edge * 3) for _ in range(edge)))
    return png + b"\x00" * (size - len(png))


def max_size_video(size: int) -> bytes:
    """`size` bytes that the upload check takes for an MP4 (an `ftyp` box, then data)."""
    ftyp = struct.pack(">I4s4sI4s4s", 24, b"ftyp", b"isom", 512, b"isom", b"mp41")
    return ftyp + struct.pack(">I4s", size - len(ftyp), b"mdat") + os.urandom(size - len(ftyp) - 8)


def small_png(width: int = 256, height: int = 256) -> bytes:
    """A real RGB gradient PNG for the image request to the real provider."""
    rows = b"".join(
        b"\x00" + bytes(v for x in range(width) for v in (x % 256, y % 256, (x + y) % 256))
        for y in range(height)
    )
    return _png(width, height, rows, level=9)


def save(output: Path, name: str, result: dict[str, Any], table: str) -> None:
    output.mkdir(parents=True, exist_ok=True)
    (output / f"{name}.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    (output / f"{name}.md").write_text(table, encoding="utf-8")
    print(table)


def seconds(value: float) -> str:
    return f"{value:.2f}"


# ------------------------------------------------------------------ TS-75 (NFR-11)


def run_upload(args: argparse.Namespace) -> int:
    client = Client(args.host, MEMBERS["upload"])
    files = {
        "image": ("max-size.png", max_size_image(args.image_bytes), "image/png"),
        "video": ("max-size.mp4", max_size_video(args.video_bytes), "video/mp4"),
    }
    result: dict[str, Any] = {"test": "TS-75", "nfr": "NFR-11", "date": _now(), "kinds": {}}
    try:
        for kind, (filename, content, content_type) in files.items():
            samples: list[float] = []
            errors = 0
            for attempt in range(1, args.count + 1):
                started = time.perf_counter()
                try:
                    media = client.upload(filename, content, content_type)
                except (RuntimeError, requests.RequestException) as exc:
                    errors += 1
                    print(f"{kind} upload {attempt}: {exc}", file=sys.stderr)
                    continue
                samples.append(time.perf_counter() - started)
                client.request("DELETE", f"/media/{media['id']}")  # not timed
                print(f"{kind} upload {attempt}/{args.count}: {samples[-1]:.2f} s")
            p95 = percentile(samples, 95)
            result["kinds"][kind] = {
                "size_bytes": len(content),
                "uploads": len(samples),
                "errors": errors,
                "p50_s": round(statistics.median(samples), 3) if samples else None,
                "p95_s": round(p95, 3),
                "max_s": round(max(samples), 3) if samples else None,
                "target_p95_s": UPLOAD_TARGETS[kind],
                "met": bool(samples) and errors == 0 and p95 <= UPLOAD_TARGETS[kind],
            }
    finally:
        client.close()

    lines = [
        "| Upload | Size | Uploads | Errors | p50 (s) | p95 (s) | Max (s) | Target p95 | Met |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ]
    for kind, row in result["kinds"].items():
        lines.append(
            f"| {kind} | {row['size_bytes'] / 1024 / 1024:.0f} MiB | {row['uploads']} | "
            f"{row['errors']} | {seconds(row['p50_s'] or 0)} | {seconds(row['p95_s'])} | "
            f"{seconds(row['max_s'] or 0)} | ≤ {row['target_p95_s']:.0f} s | "
            f"{'yes' if row['met'] else '**no**'} |"
        )
    save(args.output, "upload", result, "\n".join(lines) + "\n")
    return 0 if all(row["met"] for row in result["kinds"].values()) else 1


# ------------------------------------------------------------------ TS-77 (NFR-13)


def _timed_ai_request(
    client: Client, payload: dict[str, Any], deadline_seconds: float
) -> dict[str, Any]:
    created = client.create_ai_request(payload)
    started = time.monotonic()
    final = client.wait_for_ai_request(created["id"], deadline_seconds)
    server_seconds = None
    if final.get("completed_at"):
        server_seconds = (
            parse_time(final["completed_at"]) - parse_time(final["created_at"])
        ).total_seconds()
    return {
        "id": final["id"],
        "kind": final["kind"],
        "status": final["status"],
        "error_code": final.get("error_code"),
        "server_seconds": round(server_seconds, 3) if server_seconds is not None else None,
        "client_seconds": round(time.monotonic() - started, 3),
    }


def run_ai_timeout(args: argparse.Namespace) -> int:
    client = Client(args.host, MEMBERS["ai-timeout"])
    client.acknowledge_ai_notice()
    runs: list[dict[str, Any]] = []
    try:
        for attempt in range(1, args.count + 1):
            run = _timed_ai_request(
                client,
                {"kind": "post_draft", "prompt": "Timing test: draft a short post about caching."},
                deadline_seconds=args.timeout + args.grace + 30,
            )
            elapsed = run["server_seconds"] if run["server_seconds"] is not None else 0.0
            run["met"] = (
                run["status"] == "failed"
                and run["error_code"] == "timeout"
                and args.timeout - 1 <= elapsed <= args.timeout + args.grace
            )
            runs.append(run)
            print(
                f"timeout run {attempt}/{args.count}: status={run['status']} "
                f"error_code={run['error_code']} after {elapsed:.1f} s"
            )
    finally:
        client.close()

    result = {
        "test": "TS-77",
        "nfr": "NFR-13",
        "part": "timeout",
        "date": _now(),
        "timeout_s": args.timeout,
        "runs": runs,
    }
    lines = [
        "| Run | Status | Error code | Created → final (s) | Expected | Met |",
        "| ---: | --- | --- | ---: | --- | --- |",
    ]
    for index, run in enumerate(runs, start=1):
        lines.append(
            f"| {index} | {run['status']} | {run['error_code'] or '—'} | "
            f"{seconds(run['server_seconds'] or 0)} | failed, `timeout`, at "
            f"{args.timeout:.0f}–{args.timeout + args.grace:.0f} s | "
            f"{'yes' if run['met'] else '**no**'} |"
        )
    save(args.output, "ai-timeout", result, "\n".join(lines) + "\n")
    return 0 if runs and all(run["met"] for run in runs) else 1


def run_ai_real(args: argparse.Namespace) -> int:
    batches: list[tuple[str, int, Any]] = [
        ("text", args.text, None),
        ("image", args.images, small_png()),
    ]
    if args.video is not None:
        batches.append(("video", args.videos, args.video.read_bytes()))
    else:
        print("No --video given: the video requests are skipped.")

    runs: list[dict[str, Any]] = []
    for kind, count, media in batches:
        if count <= 0:
            continue
        client = Client(args.host, MEMBERS[f"ai-{kind}"])
        client.acknowledge_ai_notice()
        try:
            for attempt in range(1, count + 1):
                if kind == "text":
                    payload: dict[str, Any] = {
                        "kind": "post_draft",
                        "prompt": f"Draft a two-sentence post about database indexes (#{attempt}).",
                    }
                else:
                    filename, content_type = (
                        ("image.png", "image/png") if kind == "image" else ("clip.mp4", "video/mp4")
                    )
                    uploaded = client.upload(filename, media, content_type)
                    payload = {
                        "kind": "media_inference",
                        "prompt": "Describe this briefly.",
                        "media_ids": [uploaded["id"]],
                    }
                run = _timed_ai_request(client, payload, deadline_seconds=AI_TIMEOUT_SECONDS + 60)
                run["type"] = kind
                elapsed = run["server_seconds"] if run["server_seconds"] is not None else math.inf
                run["met"] = run["status"] == "completed" and elapsed <= AI_TARGETS[kind]
                runs.append(run)
                print(
                    f"{kind} {attempt}/{count}: status={run['status']} "
                    f"error_code={run['error_code']} after {elapsed:.1f} s"
                )
        finally:
            client.close()

    result = {"test": "TS-77", "nfr": "NFR-13", "part": "real provider", "date": _now()}
    lines = [
        "| Type | Requests | Completed | p50 (s) | p95 (s) | Max (s) | Target | Met |",
        "| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ]
    summary: dict[str, Any] = {}
    for kind in ("text", "image", "video"):
        kind_runs = [run for run in runs if run["type"] == kind]
        if not kind_runs:
            continue
        times = [run["server_seconds"] for run in kind_runs if run["status"] == "completed"]
        met = all(run["met"] for run in kind_runs)
        summary[kind] = {
            "requests": len(kind_runs),
            "completed": len(times),
            "p50_s": round(statistics.median(times), 3) if times else None,
            "p95_s": round(percentile(times, 95), 3) if times else None,
            "max_s": round(max(times), 3) if times else None,
            "target_s": AI_TARGETS[kind],
            "met": met,
        }
        row = summary[kind]
        lines.append(
            f"| {kind} | {row['requests']} | {row['completed']} | "
            f"{seconds(row['p50_s'] or 0)} | {seconds(row['p95_s'] or 0)} | "
            f"{seconds(row['max_s'] or 0)} | each ≤ {row['target_s']:.0f} s | "
            f"{'yes' if met else '**no**'} |"
        )
    result["summary"] = summary
    result["runs"] = runs
    save(args.output, "ai-real", result, "\n".join(lines) + "\n")
    return 0 if runs and all(run["met"] for run in runs) else 1


# ------------------------------------------------------------------ CLI


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--host", default="http://backend:8000", help="Backend base URL.")
    parser.add_argument("--output", type=Path, default=Path("reports"), help="Report folder.")
    commands = parser.add_subparsers(dest="command", required=True)

    upload = commands.add_parser("upload", help="TS-75: maximum-size upload timing (NFR-11).")
    upload.add_argument("--count", type=int, default=20, help="Uploads per kind (default 20).")
    upload.add_argument("--image-bytes", type=int, default=IMAGE_MAX_BYTES)
    upload.add_argument("--video-bytes", type=int, default=VIDEO_MAX_BYTES)

    timeout = commands.add_parser("ai-timeout", help="TS-77: the 60 s timeout path (NFR-13).")
    timeout.add_argument("--count", type=int, default=1, help="Timed-out requests (default 1).")
    timeout.add_argument("--timeout", type=float, default=AI_TIMEOUT_SECONDS)
    timeout.add_argument(
        "--grace",
        type=float,
        default=15.0,
        help="Seconds allowed past the timeout for queueing and polling (default 15).",
    )

    real = commands.add_parser("ai-real", help="TS-77: real-provider timing (NFR-13).")
    real.add_argument("--text", type=int, default=10, help="Text requests (default 10).")
    real.add_argument("--images", type=int, default=5, help="Image requests (default 5).")
    real.add_argument("--videos", type=int, default=2, help="Video requests (default 2).")
    real.add_argument("--video", type=Path, help="An MP4 of at most AI_VIDEO_MAX_BYTES.")

    args = parser.parse_args(argv)
    handlers = {"upload": run_upload, "ai-timeout": run_ai_timeout, "ai-real": run_ai_real}
    try:
        return handlers[args.command](args)
    except (RuntimeError, requests.RequestException) as exc:
        print(f"{args.command}: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
