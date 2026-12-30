"""Serve just the portal assets on loopback. Disable external feeds for the exercise."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
TYPES = {".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
         ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml",
         ".bib": "text/plain", ".md": "text/plain;charset=utf-8"}


def assets():
    paths = [ROOT / name for name in ("app.js", "index.html", "styles.css", "static_api_shim.js",
                                      "vendor/plotly.min.js", "data/static_bundle.json",
                                      "research/example.json", "research/paper.json")]
    for folder in ("overview", "research"):
        paths.extend(p for p in (ROOT / folder).iterdir() if p.suffix in TYPES and p.suffix != ".json")
    paths.extend((ROOT / "overview/receipts").glob("*.json"))
    files = {"/" + p.relative_to(ROOT).as_posix(): p for p in paths
             if p.is_file() and p.resolve() == p}
    files["/"] = files["/index.html"]
    if "/research/index.html" in files:
        files["/research/"] = files["/research/index.html"]
    return files


class Portal(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = self.server.files.get(urlsplit(self.path).path)
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}" or path is None:
            return self.send_error(404)
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", TYPES[path.suffix])
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self' data: blob: 'unsafe-inline' "
                         "'unsafe-eval'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Portal) as httpd:
        httpd.files = assets()
        print(f"http://127.0.0.1:{httpd.server_port}/research/experiments.html", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
