#!/usr/bin/env sh
set -eu

python3 -c '
import sys
from pydantic import ValidationError
from app.core.config import get_settings

try:
    get_settings()
except ValidationError as exc:
    for err in exc.errors():
        msg = err.get("msg", exc)
        print(f"Configuration error: {msg}", file=sys.stderr)
    sys.exit(1)
'

echo "Applying Alembic database migrations..."
alembic upgrade head

if [ "$#" -gt 0 ]; then
    exec "$@"
fi

if [ "${ENVIRONMENT:-local}" = "local" ]; then
    exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir app
else
    exec uvicorn app.main:app --host 0.0.0.0 --port 8000
fi
