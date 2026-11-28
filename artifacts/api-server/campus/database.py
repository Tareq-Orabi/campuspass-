"""Small transaction boundary shared by PostgreSQL and the single-instance demo."""
import json
import os
import sqlite3
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

sqlite_override = ContextVar('campus_sqlite_override', default=None)


@contextmanager
def at_sqlite_path(path):
    token = sqlite_override.set(path)
    try:
        yield
    finally:
        sqlite_override.reset(token)


def backend():
    return "postgresql" if os.environ.get("DATABASE_URL") else "sqlite"


class Connection:
    def __init__(self, raw, postgres):
        self.raw = raw
        self.postgres = postgres

    def execute(self, sql, params=()):
        return self.raw.execute(sql if self.postgres else sql.replace("%s", "?"), params)

    def locked(self, sql, params=()):
        return self.execute(sql + (" FOR UPDATE" if self.postgres else ""), params)

    def namespace_lock(self, key):
        if self.postgres:
            self.execute("SELECT pg_advisory_xact_lock(%s)", (key,))


sqlite3.register_adapter(Jsonb, lambda v: json.dumps(v.obj))
sqlite3.register_converter("JSONB", json.loads)


@contextmanager
def connect(*, write=False):
    if backend() == "postgresql":
        with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=5) as raw:
            yield Connection(raw, True)
        return
    default = Path(__file__).resolve().parents[3] / (".campus-demo" if os.getenv("CAMPUS_MODE") == "sandbox" else ".campus-prototype" if os.getenv("CAMPUS_MODE") == "prototype" else ".campus-live") / "state.sqlite3"
    path = sqlite_override.get() or Path(os.environ.get("CAMPUS_SQLITE_PATH", default))
    path.parent.mkdir(exist_ok=True, parents=True)
    raw = sqlite3.connect(path, timeout=10, detect_types=sqlite3.PARSE_DECLTYPES)
    try:
        raw.execute("PRAGMA foreign_keys=ON")
        raw.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield Connection(raw, False)
        raw.commit()
    except BaseException:
        raw.rollback()
        raise
    finally:
        raw.close()


def setup_schema():
    sql = Path(__file__).with_name("schema.sql").read_text()
    with connect(write=True) as conn:
        conn.namespace_lock(715030)
        statements = "\n".join(line for line in sql.splitlines() if not line.startswith("--"))
        for statement in statements.split(";"):
            if statement.strip():
                conn.execute(statement)
