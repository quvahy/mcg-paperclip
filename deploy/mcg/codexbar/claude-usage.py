import json
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import URLError
from urllib.request import urlopen


def public_usage(payload):
    accounts = payload if isinstance(payload, list) else [payload]
    account = next(item for item in accounts if item.get("provider") == "claude")
    usage = account["usage"]
    result = {"provider": "claude", "updatedAt": usage.get("updatedAt")}
    for name in ("primary", "secondary", "tertiary"):
        window = usage.get(name)
        result[name] = (
            {field: window.get(field) for field in ("usedPercent", "windowMinutes", "resetsAt")}
            if window else None
        )
    return result


class UsageHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?", 1)[0] != "/usage":
            self.send_error(404)
            return
        try:
            with urlopen("http://127.0.0.1:8787/usage?provider=claude", timeout=30) as response:
                result = public_usage(json.load(response))
            if result["primary"] is None and result["secondary"] is None:
                raise ValueError("No usage windows")
            status = 200
        except (URLError, OSError, ValueError, TypeError, KeyError, StopIteration):
            status, result = 503, {"error": "claude_usage_unavailable"}
        body = json.dumps(result).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), UsageHandler, bind_and_activate=False) as server:
        server.socket.close()
        server.socket = socket.socket(fileno=3)
        server.serve_forever()
