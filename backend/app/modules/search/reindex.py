"""Rebuild every search index from the database (WBS-9.1).

Needed once for content that existed before the indexer, after `make seed`, and to repair
events the indexer skipped. Search stays online: documents are rewritten in place and only
then are the ones this run did not write removed. Pass `--recreate` after a mapping change
to delete and recreate the indices first (search is empty until the run finishes).

Each bulk write and delete is retried `REINDEX_OUTAGE_RETRIES` times with backoff when
Elasticsearch is briefly unavailable. A longer outage stops the run with an error; running
it again is safe and finishes the job.

Run with: `make search-reindex` or `python -m app.modules.search.reindex [--recreate]`
"""

from __future__ import annotations

import argparse
import logging
import time
from collections.abc import Callable, Sequence

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.logging import configure_logging

from . import service
from .repository import SearchRepository, build_client, quiet_client_logs

logger = logging.getLogger("app.modules.search.reindex")

# Retries after an outage, waiting 1, 2, 4, 8 and 16 s (31 s in all).
REINDEX_OUTAGE_RETRIES = 5


def wait_for_elasticsearch(
    repository: SearchRepository,
    *,
    timeout_seconds: float,
    interval_seconds: float = 2.0,
    sleep_fn: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> bool:
    """Ping until the cluster answers or `timeout_seconds` pass; True when it answered."""
    deadline = clock() + timeout_seconds
    while True:
        if repository.ping():
            return True
        if clock() >= deadline:
            return False
        sleep_fn(interval_seconds)


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint; returns 0 on success, 1 when Elasticsearch never answered."""
    parser = argparse.ArgumentParser(description="Rebuild the search indices from the database.")
    parser.add_argument(
        "--recreate",
        action="store_true",
        help="Delete and recreate the indices first (after a mapping change).",
    )
    parser.add_argument(
        "--wait-seconds",
        type=float,
        default=120.0,
        help="How long to wait for Elasticsearch to answer (default: 120).",
    )
    args = parser.parse_args(argv)

    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    quiet_client_logs()
    repository = SearchRepository(
        build_client(settings),
        prefix=settings.SEARCH_INDEX_PREFIX,
        outage_retries=REINDEX_OUTAGE_RETRIES,
    )
    if not wait_for_elasticsearch(repository, timeout_seconds=args.wait_seconds):
        logger.error("Elasticsearch did not answer at %s.", settings.ELASTICSEARCH_URL)
        return 1

    result = service.reindex(
        session_factory=SessionLocal,
        repository=repository,
        recreate=args.recreate,
    )
    for entity_type, written in result.written.items():
        print(
            f"{repository.index_name(entity_type)}: {written} written, "
            f"{result.removed[entity_type]} stale removed"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
