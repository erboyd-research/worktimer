"""Local calendar attendance and study-time tracker (Python standard library only)."""

from __future__ import annotations

import argparse
import json
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from calendar_import import MAX_FILE_BYTES, parse_ics


ROOT = Path(__file__).resolve().parent
DB = ROOT / "tracker.sqlite3"
SEED = ROOT / "calendar_seed.json"
HOST = "127.0.0.1"
PORT = 8765
ATTENDANCE = {"unreviewed", "attended", "missed", "cancelled"}
CATEGORIES = {"study", "project", "personal", "break"}


def connection(db_path: Path = DB) -> sqlite3.Connection:
    db = sqlite3.connect(db_path, timeout=10)
    db.row_factory = sqlite3.Row
    return db


@contextmanager
def open_db(db_path: Path = DB):
    db = connection(db_path)
    try:
        with db:
            yield db
    finally:
        db.close()


def category_for(title: str) -> str:
    value = title.casefold()
    if "decompress" in value or "break" in value:
        return "break"
    if "comp" in value or "lecture" in value or "tutorial" in value or "check canvas" in value:
        return "study"
    if "linkedin" in value or "coursity" in value or "memo" in value:
        return "project"
    return "personal"


def scheduled_minutes(start: str, end: str) -> int:
    try:
        first = datetime.fromisoformat(start)
        last = datetime.fromisoformat(end)
        if first.tzinfo is None or last.tzinfo is None:
            return 0
        return max(0, round((last - first).total_seconds() / 60))
    except (TypeError, ValueError):
        return 0


def init_db(db_path: Path = DB, seed_path: Path = SEED) -> None:
    with open_db(db_path) as db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                url TEXT NOT NULL DEFAULT '',
                location TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL,
                attendance TEXT NOT NULL DEFAULT 'unreviewed',
                actual_minutes INTEGER,
                catchup_done INTEGER NOT NULL DEFAULT 0,
                catchup_minutes INTEGER NOT NULL DEFAULT 0,
                imported_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS manual_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                day TEXT NOT NULL,
                title TEXT NOT NULL,
                minutes INTEGER NOT NULL
            );
            """
        )
        count = db.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    if count == 0 and seed_path.exists():
        import_events(json.loads(seed_path.read_text(encoding="utf-8")), db_path)


def import_events(items: list[dict], db_path: Path = DB) -> int:
    if not isinstance(items, list):
        raise ValueError("Calendar input must be a JSON array of events")
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    imported = 0
    with open_db(db_path) as db:
        for item in items:
            if not isinstance(item, dict):
                raise ValueError("Every calendar event must be an object")
            event_id = str(item.get("id") or "").strip()
            title = str(item.get("summary") or item.get("title") or "").strip()
            start = str(item.get("start") or "").strip()
            end = str(item.get("end") or "").strip()
            if not event_id or not title or not start or not end:
                continue
            try:
                date.fromisoformat(start[:10])
                date.fromisoformat(end[:10])
            except ValueError:
                continue
            status = str(item.get("attendance") or "unreviewed")
            if status not in ATTENDANCE:
                status = "unreviewed"
            category = str(item.get("category") or category_for(title))
            if category not in CATEGORIES:
                category = category_for(title)
            if item.get("status") == "cancelled":
                status = "cancelled"
            db.execute(
                """
                INSERT INTO events
                (id, title, start_time, end_time, url, location, category, attendance,
                 catchup_done, catchup_minutes, imported_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    title=excluded.title, start_time=excluded.start_time,
                    end_time=excluded.end_time, url=excluded.url,
                    location=excluded.location, imported_at=excluded.imported_at
                """,
                (
                    event_id, title, start, end, str(item.get("url") or ""),
                    str(item.get("location") or ""), category, status,
                    int(bool(item.get("catchup_done"))),
                    int(item.get("catchup_minutes") or 0), stamp,
                ),
            )
            imported += 1
    return imported


def get_state(db_path: Path = DB) -> dict:
    with open_db(db_path) as db:
        events = [dict(row) for row in db.execute("SELECT * FROM events ORDER BY start_time, title")]
        sessions = [dict(row) for row in db.execute("SELECT * FROM manual_sessions ORDER BY day DESC, id DESC")]
    for event in events:
        event["scheduled_minutes"] = scheduled_minutes(event["start_time"], event["end_time"])
        event["catchup_done"] = bool(event["catchup_done"])
    return {"events": events, "manual_sessions": sessions}


def update_event(data: dict, db_path: Path = DB) -> None:
    event_id = data.get("id")
    if not isinstance(event_id, str) or not event_id:
        raise ValueError("Event ID is required")
    allowed = {
        "attendance": ("attendance", ATTENDANCE),
        "category": ("category", CATEGORIES),
        "actual_minutes": ("actual_minutes", None),
        "catchup_done": ("catchup_done", None),
        "catchup_minutes": ("catchup_minutes", None),
    }
    changes = []
    values = []
    for key, (column, choices) in allowed.items():
        if key not in data:
            continue
        value = data[key]
        if choices is not None:
            if value not in choices:
                raise ValueError(f"Invalid {key}")
        elif key == "catchup_done":
            if not isinstance(value, bool):
                raise ValueError("catchup_done must be true or false")
            value = int(value)
        elif value is not None:
            if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 1440:
                raise ValueError(f"{key} must be 0–1440 minutes")
        changes.append(f"{column} = ?")
        values.append(value)
    if not changes:
        raise ValueError("No changes supplied")
    with open_db(db_path) as db:
        cur = db.execute(f"UPDATE events SET {', '.join(changes)} WHERE id = ?", (*values, event_id))
        if cur.rowcount != 1:
            raise ValueError("Event not found")


def add_manual(data: dict, db_path: Path = DB) -> None:
    title = str(data.get("title") or "").strip()
    day = str(data.get("day") or "")
    minutes = data.get("minutes")
    if not title or len(title) > 160:
        raise ValueError("Enter a session title (up to 160 characters)")
    try:
        date.fromisoformat(day)
    except ValueError as exc:
        raise ValueError("Enter a valid date") from exc
    if isinstance(minutes, bool) or not isinstance(minutes, int) or not 1 <= minutes <= 1440:
        raise ValueError("Minutes must be between 1 and 1440")
    with open_db(db_path) as db:
        db.execute("INSERT INTO manual_sessions (day, title, minutes) VALUES (?, ?, ?)", (day, title, minutes))


def delete_manual(data: dict, db_path: Path = DB) -> None:
    session_id = data.get("id")
    if isinstance(session_id, bool) or not isinstance(session_id, int):
        raise ValueError("Session ID is required")
    with open_db(db_path) as db:
        cur = db.execute("DELETE FROM manual_sessions WHERE id = ?", (session_id,))
        if cur.rowcount != 1:
            raise ValueError("Session not found")


class Handler(BaseHTTPRequestHandler):
    def send_bytes(self, body: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, value: dict, status: int = 200) -> None:
        self.send_bytes(json.dumps(value, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", status)

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/state":
            self.send_json(get_state())
            return
        if path == "/api/export":
            body = json.dumps(get_state(), ensure_ascii=False, indent=2).encode("utf-8")
            self.send_bytes(body, "application/json; charset=utf-8")
            return
        files = {"/": ("index.html", "text/html; charset=utf-8"), "/hub": ("hub.html", "text/html; charset=utf-8"), "/app.js": ("app.js", "text/javascript; charset=utf-8"), "/style.css": ("style.css", "text/css; charset=utf-8")}
        if path not in files:
            self.send_json({"error": "Not found"}, 404)
            return
        filename, content_type = files[path]
        self.send_bytes((ROOT / filename).read_bytes(), content_type)

    def do_POST(self) -> None:
        origin = self.headers.get("Origin")
        if origin and origin != f"http://{HOST}:{PORT}":
            self.send_json({"error": "Invalid origin"}, 403)
            return
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            self.send_json({"error": "JSON required"}, 415)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            path = urlparse(self.path).path
            if not 0 < length <= (MAX_FILE_BYTES * 2 if path == "/api/import" else 32768):
                raise ValueError("Request is too large or empty")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("JSON object required")
            if path == "/api/event":
                update_event(data)
            elif path == "/api/manual":
                add_manual(data)
            elif path == "/api/manual/delete":
                delete_manual(data)
            elif path == "/api/import":
                filename = str(data.get("filename") or "").lower()
                content = data.get("content")
                if not isinstance(content, str) or len(content.encode("utf-8")) > MAX_FILE_BYTES:
                    raise ValueError("Choose a calendar file smaller than 2 MB")
                if filename.endswith(".ics"):
                    items = parse_ics(content)
                elif filename.endswith(".json"):
                    items = json.loads(content)
                else:
                    raise ValueError("Choose a .ics or calendar-events .json file")
                count = import_events(items)
                if not count:
                    raise ValueError("No usable events were found in that file")
                self.send_json({"ok": True, "imported": count, **get_state()})
                return
            else:
                self.send_json({"error": "Not found"}, 404)
                return
            self.send_json({"ok": True, **get_state()})
        except (ValueError, json.JSONDecodeError) as exc:
            self.send_json({"error": str(exc)}, 400)


def main() -> None:
    parser = argparse.ArgumentParser(description="Local study-time tracker")
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("serve", help="start the local web app")
    importing = sub.add_parser("import", help="merge a Google Calendar JSON export")
    importing.add_argument("file", type=Path)
    sub.add_parser("status", help="print a compact summary for scheduled reminders")
    args = parser.parse_args()
    init_db()
    if args.command == "import":
        count = import_events(json.loads(args.file.read_text(encoding="utf-8")))
        print(f"Imported {count} events. Existing review decisions were preserved.")
    elif args.command == "status":
        state = get_state()
        print(f"{len(state['events'])} calendar events; {len(state['manual_sessions'])} manual sessions")
    else:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
        print(f"Study Tracker running at http://{HOST}:{PORT}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
