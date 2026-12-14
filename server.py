import json
import os
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
USERS_FILE = BASE_DIR / "users.jsonl"
PORT = int(os.environ.get("PORT", "8080"))


def load_users_map():
    users = {}
    if not USERS_FILE.exists():
        return users
    with USERS_FILE.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
                email = str(rec.get("email", "")).strip().lower()
                if email:
                    users[email] = rec
            except json.JSONDecodeError:
                continue
    return users


def write_users_map(users):
    with USERS_FILE.open("w", encoding="utf-8") as f:
        for rec in users.values():
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")


class PhantomHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def _send_json(self, code, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(body.decode("utf-8"))

    def do_POST(self):
        if self.path == "/api/register":
            try:
                data = self._read_json()
            except Exception:
                return self._send_json(400, {"ok": False, "error": "Invalid JSON."})

            name = str(data.get("name", "")).strip()
            email = str(data.get("email", "")).strip().lower()
            password = str(data.get("password", ""))

            if len(name) < 2:
                return self._send_json(400, {"ok": False, "error": "Full name must be at least 2 characters."})
            if not email.endswith("@gmail.com") or len(email) < 11:
                return self._send_json(400, {"ok": False, "error": "Valid @gmail.com address required."})
            if len(password) < 6:
                return self._send_json(400, {"ok": False, "error": "Password must be at least 6 characters."})

            users = load_users_map()
            if email in users:
                return self._send_json(409, {"ok": False, "error": "Gmail already registered. Please login."})

            record = {
                "name": name,
                "email": email,
                "password": password,
                "registeredAt": datetime.now(timezone.utc).isoformat(),
                "activated14Days": False,
                "activatedAt": None,
                "activeUntil": None,
            }
            users[email] = record
            write_users_map(users)
            return self._send_json(200, {"ok": True, "user": record})

        if self.path == "/api/activate":
            try:
                data = self._read_json()
            except Exception:
                return self._send_json(400, {"ok": False, "error": "Invalid JSON."})

            email = str(data.get("email", "")).strip().lower()
            confirmed = bool(data.get("confirmed", False))

            if not confirmed:
                return self._send_json(400, {"ok": False, "error": "Confirmation checkbox is required."})

            users = load_users_map()
            user = users.get(email)
            if not user:
                return self._send_json(404, {"ok": False, "error": "User record not found."})

            now = datetime.now(timezone.utc)
            until = now + timedelta(days=14)
            user["activated14Days"] = True
            user["activatedAt"] = now.isoformat()
            user["activeUntil"] = until.isoformat()

            users[email] = user
            write_users_map(users)
            return self._send_json(200, {"ok": True, "user": user})

        return self._send_json(404, {"ok": False, "error": "Endpoint not found."})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), PhantomHandler)
    print(f"AEGIS PHANTOM server running at http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        
