"""Export the FastAPI OpenAPI specification to docs/api/openapi.json."""

import argparse
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _default_output_path() -> Path:
    repo_docs = REPO_ROOT / "docs"
    if repo_docs.is_dir():
        return repo_docs / "api" / "openapi.json"
    return BACKEND_DIR / "docs" / "api" / "openapi.json"


def export_openapi(output_path: Path | None = None) -> Path:
    """Generate the OpenAPI schema from create_app() and write it to disk."""
    from app.main import create_app

    target = output_path or _default_output_path()
    target.parent.mkdir(parents=True, exist_ok=True)

    application = create_app()
    schema = application.openapi()
    target.write_text(f"{json.dumps(schema, indent=2)}\n", encoding="utf-8")
    return target


def main() -> None:
    """Parse CLI arguments and write the OpenAPI JSON artifact."""
    parser = argparse.ArgumentParser(description="Export OpenAPI schema to JSON.")
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Destination file path (defaults to docs/api/openapi.json).",
    )
    args = parser.parse_args()
    written = export_openapi(args.output)
    print(f"Exported OpenAPI specification to {written}")


if __name__ == "__main__":
    main()
