"""Separate public demo visitors without requiring accounts or storing browser identifiers."""

import os
from pathlib import Path
import re
import secrets
from threading import Lock
import time

from .database import at_sqlite_path, setup_schema
from .prototype import bootstrap

COOKIE = 'campus_demo'
LIFETIME = 7 * 86400
MAX_SESSIONS = 512
SESSION_ID = re.compile(r'[a-f0-9]{64}')
_creation_lock = Lock()


def directory():
    if os.getenv('CAMPUS_MODE') == 'prototype' and os.getenv('CAMPUS_DEMO_SESSIONS_DIR'):
        return Path(os.environ['CAMPUS_DEMO_SESSIONS_DIR'])
    return None


def existing(root, token):
    if not SESSION_ID.fullmatch(token):
        return None
    path = root / (token + '.sqlite3')
    try:
        if path.stat().st_mtime > time.time() - LIFETIME:
            return path
    except FileNotFoundError:
        pass
    return None


def create(root):
    # A single API process owns this SQLite directory. Never initialize a path
    # supplied by a client, and publish the database only after seeding succeeds.
    with _creation_lock:
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        cutoff = time.time() - LIFETIME
        active = 0
        for path in root.glob('*.sqlite3'):
            if not SESSION_ID.fullmatch(path.stem):
                continue
            if path.stat().st_mtime <= cutoff:
                path.unlink()
            else:
                active += 1
        if active >= MAX_SESSIONS:
            return None
        token = secrets.token_hex(32)
        pending = root / (token + '.pending')
        try:
            with at_sqlite_path(pending):
                setup_schema()
                bootstrap()
            pending.rename(root / (token + '.sqlite3'))
        finally:
            pending.unlink(missing_ok=True)
        return token
