#!/usr/bin/env python3

from __future__ import annotations

import argparse
import csv
import json
import re
import subprocess
import threading
import time
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HEARTBEAT_TIMEOUT_SECONDS = 12
STARTUP_GRACE_SECONDS = 60
SHUTDOWN_GRACE_SECONDS = 3


class LauncherState:
    def __init__(self) -> None:
        self.active_tabs: dict[str, float] = {}
        self.lock = threading.Lock()
        self.seen_client = False
        self.shutdown_started_at: float | None = None
        self.started_at = time.time()

    def touch(self, tab_id: str) -> None:
        now = time.time()

        with self.lock:
            self.active_tabs[tab_id] = now
            self.seen_client = True
            self.shutdown_started_at = None

    def close(self, tab_id: str) -> None:
        with self.lock:
            self.active_tabs.pop(tab_id, None)

            if not self.active_tabs:
                self.shutdown_started_at = time.time()

    def should_shutdown(self) -> bool:
        now = time.time()

        with self.lock:
            stale_ids = [
                tab_id
                for tab_id, last_seen_at in self.active_tabs.items()
                if now - last_seen_at > HEARTBEAT_TIMEOUT_SECONDS
            ]

            for tab_id in stale_ids:
                self.active_tabs.pop(tab_id, None)

            if self.active_tabs:
                self.shutdown_started_at = None
                return False

            if not self.seen_client:
                return now - self.started_at > STARTUP_GRACE_SECONDS

            if self.shutdown_started_at is None:
                self.shutdown_started_at = now
                return False

            return now - self.shutdown_started_at > SHUTDOWN_GRACE_SECONDS


class LauncherRequestHandler(SimpleHTTPRequestHandler):
    server_version = "RowwingLocalServer/1.0"

    def __init__(self, *args, directory: str, launcher_state: LauncherState, **kwargs):
        self.launcher_state = launcher_state
        super().__init__(*args, directory=directory, **kwargs)

    def do_POST(self) -> None:
        if self.path == "/__launcher/export-results":
            self._handle_results_export()
            return

        if self.path == "/__launcher/open-exports":
            self._handle_open_exports()
            return

        if self.path not in {"/__launcher/open", "/__launcher/ping", "/__launcher/close"}:
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        payload = self._read_json_payload()
        tab_id = payload.get("tabId")

        if not isinstance(tab_id, str) or not tab_id.strip():
            self.send_error(HTTPStatus.BAD_REQUEST, "tabId is required.")
            return

        if self.path == "/__launcher/close":
            self.launcher_state.close(tab_id)
        else:
            self.launcher_state.touch(tab_id)

        self._send_json({"ok": True})

    def do_GET(self) -> None:
        if self.path.startswith("/__launcher/"):
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        try:
            super().do_GET()
        except FileNotFoundError:
            self._serve_index()

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        if code == HTTPStatus.NOT_FOUND and not self.path.startswith("/__launcher/"):
            self._serve_index()
            return

        super().send_error(code, message, explain)

    def log_message(self, format: str, *args) -> None:
        return

    def _read_json_payload(self) -> dict[str, object]:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0

        raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"

        try:
            parsed = json.loads(raw_body.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            return {}

        return parsed if isinstance(parsed, dict) else {}

    def _send_json(self, payload: dict[str, object]) -> None:
        encoded = json.dumps(payload).encode("utf-8")
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def _handle_results_export(self) -> None:
        payload = self._read_json_payload()
        results = payload.get("results")
        session = payload.get("session")
        exported_at = payload.get("exportedAt")
        max_rounds = payload.get("maxRounds")

        if not isinstance(results, list) or not results:
            self.send_error(HTTPStatus.BAD_REQUEST, "results are required.")
            return

        if not isinstance(session, dict):
            session = {}

        session_file_hint = payload.get("sessionFileHint")
        if not isinstance(session_file_hint, str):
            session_file_hint = ""

        if not isinstance(max_rounds, int) or max_rounds < 1:
            max_rounds = max(
                (
                    len(result.get("rounds", []))
                    for result in results
                    if isinstance(result, dict) and isinstance(result.get("rounds"), list)
                ),
                default=1,
            )

        export_rows: list[list[str]] = [
            ["Exported At", exported_at if isinstance(exported_at, str) else time.strftime("%Y-%m-%d %H:%M:%S")],
            ["Session", str(session.get("title") or "Avg 500 Results")],
            ["Mode", str(session.get("summaryLabel") or "")],
            ["Structure", str(session.get("structureLabel") or "")],
            [],
        ]

        headers = ["Erg", "Athlete"]
        for index in range(1, max_rounds + 1):
            headers.append(f"Round {index} Avg500")
        headers.append("Avg")
        export_rows.append(headers)

        for result in results:
            if not isinstance(result, dict):
                continue

            rounds = result.get("rounds")
            if not isinstance(rounds, list):
                rounds = []

            row = [
                str(result.get("ergNumber") or ""),
                str(result.get("athleteName") or ""),
            ]

            for index in range(max_rounds):
                row.append(format_pace(rounds[index] if index < len(rounds) else None))

            row.append(format_pace(result.get("averageSeconds")))
            export_rows.append(row)

        export_dir = ensure_export_dir(Path(self.directory).parent)
        session_label = slugify(str(session.get("title") or session.get("summaryLabel") or "results"))
        timestamp = time.strftime("%Y-%m-%d_%H-%M-%S")
        file_stem = sanitize_filename_fragment(session_file_hint) or f"{timestamp}_{session_label or 'results'}"
        export_path = export_dir / f"{file_stem}.csv"

        with export_path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerows(export_rows)

        self._send_json({"ok": True, "filePath": str(export_path)})

    def _handle_open_exports(self) -> None:
        export_dir = ensure_export_dir(Path(self.directory).parent)
        try:
            subprocess.run(["open", str(export_dir)], check=False)
        except OSError as error:
            self.send_error(HTTPStatus.INTERNAL_SERVER_ERROR, str(error))
            return

        self._send_json({"ok": True, "exportDirectory": str(export_dir)})

    def _serve_index(self) -> None:
        index_path = Path(self.directory) / "index.html"

        if not index_path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "index.html was not found.")
            return

        body = index_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Serve the exported Rowwing Metrics web app.")
    parser.add_argument("--dir", required=True, help="Directory to serve.")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind.")
    parser.add_argument("--port", required=True, type=int, help="Port to bind.")
    return parser


def monitor_tabs(server: ThreadingHTTPServer, launcher_state: LauncherState) -> None:
    while True:
        time.sleep(1)

        if launcher_state.should_shutdown():
            server.shutdown()
            return


def format_pace(value: object) -> str:
    if not isinstance(value, (int, float)):
        return ""

    total_tenths = round(float(value) * 10)
    minutes = total_tenths // 600
    seconds = (total_tenths % 600) // 10
    tenths = total_tenths % 10
    return f"{minutes}:{seconds:02d}.{tenths}"


def slugify(value: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", "-", value.strip().lower())
    return normalized.strip("-")[:60]


def sanitize_filename_fragment(value: str) -> str:
    normalized = re.sub(r"[^A-Za-z0-9._-]+", "-", value.strip())
    return normalized.strip("-._")[:100]


def ensure_export_dir(project_root: Path) -> Path:
    export_dir = project_root / "exports"
    export_dir.mkdir(parents=True, exist_ok=True)
    return export_dir


def main() -> None:
    args = build_parser().parse_args()
    launcher_state = LauncherState()

    handler = partial(
        LauncherRequestHandler,
        directory=args.dir,
        launcher_state=launcher_state,
    )

    server = ThreadingHTTPServer((args.host, args.port), handler)
    server.daemon_threads = True

    monitor_thread = threading.Thread(
      target=monitor_tabs,
      args=(server, launcher_state),
      daemon=True,
    )
    monitor_thread.start()

    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
