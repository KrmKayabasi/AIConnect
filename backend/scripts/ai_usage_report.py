"""Print AI calls, failures, tokens and cost per day and provider (weekly quota check, R-10).

Run with `make ai-usage`, or inside the backend container:
    python scripts/ai_usage_report.py [--days 7]
"""

import argparse
import sys
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import TYPE_CHECKING

BACKEND_DIR = Path(__file__).resolve().parents[1]

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from app.modules.ai_assistant.schemas import AIUsageDay

_HEADERS = ("Day", "Provider", "Calls", "Failures", "Input tokens", "Output tokens", "Cost (USD)")


def render_report(rows: Sequence["AIUsageDay"], *, days: int, now: datetime) -> str:
    """Format the usage rows as a plain-text table with a total line."""
    today = now.astimezone(UTC).date()
    first_day = today - timedelta(days=days - 1)
    title = f"AI usage, last {days} days ({first_day} to {today}, UTC)"
    if not rows:
        return f"{title}\n\nNo AI calls recorded in this period."

    table: list[tuple[str, ...]] = [
        (
            row.day.isoformat(),
            row.provider,
            str(row.calls),
            str(row.failures),
            str(row.input_tokens),
            str(row.output_tokens),
            f"{row.cost_usd:.6f}",
        )
        for row in rows
    ]
    total_cost = sum((row.cost_usd for row in rows), Decimal(0))
    table.append(
        (
            "Total",
            "",
            str(sum(row.calls for row in rows)),
            str(sum(row.failures for row in rows)),
            str(sum(row.input_tokens for row in rows)),
            str(sum(row.output_tokens for row in rows)),
            f"{total_cost:.6f}",
        )
    )

    widths = [max(len(line[i]) for line in (_HEADERS, *table)) for i in range(len(_HEADERS))]

    def fmt(line: tuple[str, ...]) -> str:
        cells = [
            cell.ljust(width) if i < 2 else cell.rjust(width)
            for i, (cell, width) in enumerate(zip(line, widths, strict=True))
        ]
        return "  ".join(cells).rstrip()

    rule = "  ".join("-" * width for width in widths)
    body = [fmt(line) for line in table[:-1]]
    return "\n".join([title, "", fmt(_HEADERS), rule, *body, rule, fmt(table[-1])])


def main(
    argv: Sequence[str] | None = None,
    *,
    session_factory: Callable[[], AbstractContextManager["Session"]] | None = None,
    now: datetime | None = None,
) -> int:
    """Query the usage summary and print it to stdout."""
    parser = argparse.ArgumentParser(description="Print the AI usage summary per day.")
    parser.add_argument("--days", type=int, default=7, help="Number of days (default: 7).")
    args = parser.parse_args(argv)
    if args.days < 1:
        parser.error("--days must be at least 1")

    from app.modules.ai_assistant import service

    if session_factory is None:
        from app.core.database import SessionLocal

        session_factory = SessionLocal

    current = now or datetime.now(UTC)
    with session_factory() as session:
        rows = service.get_usage_summary(session, days=args.days, now=current)
    print(render_report(rows, days=args.days, now=current))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
