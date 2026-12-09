"""Segment cache: same sentence, same direction, same settings -> no work."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading


class Cache:
    def __init__(self, path: str | None = None):
        self.path = path or os.path.join(
            os.path.expanduser("~"), ".cache", "setu", "segments.sqlite3"
        )
        self._lock = threading.Lock()
        self._conn = None
        self.hits = 0
        self.misses = 0

    def _db(self):
        if self._conn is None:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            self._conn = sqlite3.connect(self.path, check_same_thread=False)
            self._conn.execute(
                "CREATE TABLE IF NOT EXISTS seg (k TEXT PRIMARY KEY, v TEXT)"
            )
            self._conn.commit()
        return self._conn

    @staticmethod
    def key(text: str, src: str, tgt: str, tag: str) -> str:
        raw = json.dumps([text, src, tgt, tag], ensure_ascii=False)
        return hashlib.sha1(raw.encode("utf-8")).hexdigest()

    def get(self, k: str) -> str | None:
        with self._lock:
            row = self._db().execute("SELECT v FROM seg WHERE k=?", (k,)).fetchone()
        if row:
            self.hits += 1
            return row[0]
        self.misses += 1
        return None

    def put(self, k: str, v: str):
        with self._lock:
            db = self._db()
            db.execute("INSERT OR REPLACE INTO seg (k, v) VALUES (?, ?)", (k, v))
            db.commit()

    def close(self):
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None
