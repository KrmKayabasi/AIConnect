"""Convert images uploaded before WebP conversion, and add their smaller copies.

Run once after migrating, with `make convert-images`, or inside the backend container:
    python scripts/convert_images.py [--dry-run]

The original objects are deleted once their WebP copies are saved. Safe to run again.
"""

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def main(argv: list[str] | None = None) -> int:
    """Convert every older image; returns 1 when one of them could not be converted."""
    from app.core.database import SessionLocal
    from app.core.errors import AppException
    from app.core.images import InvalidImageError
    from app.modules import load_all_models
    from app.modules.post import media

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="only count the images to check")
    args = parser.parse_args(argv)

    load_all_models()
    converted = failed = before = after = 0
    with SessionLocal() as db:
        ids = media.unconverted_image_ids(db)
        db.rollback()
        print(f"{len(ids)} images to check")
        if args.dry_run:
            return 0
        for media_id in ids:
            try:
                sizes = media.convert_stored_image(db, media_id)
            except (AppException, InvalidImageError) as exc:
                failed += 1
                print(f"{media_id}: {exc}", file=sys.stderr)
                continue
            if sizes is not None:
                converted += 1
                before += sizes[0]
                after += sizes[1]
    print(
        f"Converted {converted}, failed {failed}: "
        f"{before / 1024 / 1024:.1f} MiB to {after / 1024 / 1024:.1f} MiB"
    )
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
