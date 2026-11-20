"""The running app must register every model so cross-module foreign keys resolve."""

import subprocess
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[2]

# conftest.py calls load_all_models() for the whole test session, so the check has to run
# in a fresh interpreter that only imports what the real app imports.
_CHECK_SCRIPT = """
from app.core.database import Base
import app.main  # noqa: F401

unresolved = []
for table in Base.metadata.sorted_tables:
    for fk in table.foreign_keys:
        try:
            fk.column
        except Exception as exc:
            unresolved.append(f"{table.name}.{fk.parent.name}: {exc}")
print("\\n".join(unresolved))
raise SystemExit(1 if unresolved else 0)
"""


def test_app_import_resolves_every_foreign_key() -> None:
    result = subprocess.run(
        [sys.executable, "-c", _CHECK_SCRIPT],
        cwd=BACKEND_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
