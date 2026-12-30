"""SQLite database helpers and NaN-safe JSON serialization for PTMfunc."""

from __future__ import annotations

import json
import math
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Optional

from fastapi.responses import JSONResponse

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
DB_PATH = Path(os.environ.get("PTMFUNC_DB_PATH", str(DATA_DIR / "ptmfunc.db")))
ALPHAFOLD_CACHE_DIR = DATA_DIR / "alphafold_cache"


def sanitize_value(value: Any) -> Any:
    """Recursively convert NaN/Infinity floats to None for strict JSON compliance."""
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return value
    if isinstance(value, dict):
        return {k: sanitize_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [sanitize_value(v) for v in value]
    if isinstance(value, tuple):
        return [sanitize_value(v) for v in value]
    return value


def safe_json_loads(raw: Optional[str], default: Any = None) -> Any:
    """Parse a JSON string safely, sanitizing any NaN/Infinity values."""
    if not raw:
        return default
    try:
        parsed = json.loads(raw)
        return sanitize_value(parsed)
    except (ValueError, TypeError):
        return default


def safe_json_dumps(data: Any) -> str:
    """Serialize data to strict JSON without NaN or Infinity."""
    cleaned = sanitize_value(data)
    return json.dumps(cleaned, allow_nan=False, ensure_ascii=False)


class SafeJSONResponse(JSONResponse):
    """FastAPI JSONResponse that guarantees no NaN/Infinity is ever emitted."""

    def render(self, content: Any) -> bytes:
        return safe_json_dumps(content).encode("utf-8")


def db_exists() -> bool:
    """Check whether the SQLite database file exists and is non-empty."""
    return DB_PATH.exists() and DB_PATH.stat().st_size > 0


@contextmanager
def get_read_conn() -> Iterator[sqlite3.Connection]:
    """Open a read-only SQLite connection to ptmfunc.db."""
    if not db_exists():
        raise FileNotFoundError(f"Database not found at {DB_PATH}")
    uri = f"file:{DB_PATH.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def get_write_conn() -> Iterator[sqlite3.Connection]:
    """Open a WAL-mode read/write SQLite connection for api_cache updates."""
    if not db_exists():
        raise FileNotFoundError(f"Database not found at {DB_PATH}")
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS api_cache (
                cache_key TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """
        )
        yield conn
        conn.commit()
    finally:
        conn.close()


def row_to_dict(row: Optional[sqlite3.Row]) -> Optional[dict[str, Any]]:
    """Convert a sqlite3.Row to a NaN-sanitized dict."""
    if row is None:
        return None
    return {k: sanitize_value(row[k]) for k in row.keys()}


def rows_to_dicts(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    """Convert a list of sqlite3.Row objects to NaN-sanitized dicts."""
    return [{k: sanitize_value(r[k]) for k in r.keys()} for r in rows]


def get_api_cache(cache_key: str, max_age_seconds: int = 86400 * 30) -> Optional[Any]:
    """Retrieve a cached JSON payload from api_cache if present and fresh."""
    if not db_exists():
        return None
    try:
        with get_read_conn() as conn:
            row = conn.execute(
                "SELECT payload_json, updated_at FROM api_cache WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            if row is None:
                return None
            if max_age_seconds > 0 and (time.time() - int(row["updated_at"])) > max_age_seconds:
                return None
            return safe_json_loads(row["payload_json"])
    except sqlite3.Error:
        return None


def set_api_cache(cache_key: str, payload: Any) -> None:
    """Persist a JSON payload into api_cache."""
    if not db_exists():
        return
    try:
        serialized = safe_json_dumps(payload)
        now = int(time.time())
        with get_write_conn() as conn:
            conn.execute(
                """
                INSERT INTO api_cache (cache_key, payload_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (cache_key, serialized, now),
            )
    except sqlite3.Error:
        # Caching failure should never break an API response
        pass
