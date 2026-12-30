"""Serve a pinned static release and two checked aggregate files on IPv4 loopback."""
import argparse
import gzip
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import stat
import sys
import threading
import time

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'intake')]
import build
import export_portal

MIME = {'html': 'text/html', 'css': 'text/css', 'js': 'text/javascript', 'mjs': 'text/javascript',
        'json': 'application/json', 'svg': 'image/svg+xml', 'png': 'image/png',
        'bib': 'text/plain', 'md': 'text/plain'}
COUNTS = {'/counts/latest.json': 'latest.json', '/counts/previous.json': 'previous.json'}
DEFAULT = '/' + build.MAIN + '/'


def resources(directory):
    """Load only the compiled allowlist. A damaged release must never be served."""
    raw = (directory / 'site.json').read_bytes()
    expected = json.loads(raw)
    if set(expected) != build.PUBLIC or build.manifest(expected) != raw:
        raise ValueError('Unexpected manifest')
    paths, blobs = {}, {}
    root = (directory / 'site').resolve(strict=True)
    for name, checksum in expected.items():
        path = root / name
        if not path.resolve(strict=True).is_relative_to(root) or path.is_symlink() or not path.is_file():
            raise ValueError('Invalid asset')
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != checksum:
            raise ValueError('Invalid checksum')
        if name in build.ENTRIES and data.count(build.MARKER) != 1:
            raise ValueError('Missing receiver marker')
        if checksum not in blobs:
            compressed = gzip.compress(data, compresslevel=3, mtime=0) if len(data) > 1024 else None
            blobs[checksum] = (data, compressed if compressed and len(compressed) < len(data) else None)
        key = '/' + name
        paths[key] = (MIME[path.suffix[1:]], *blobs[checksum])
        if key.endswith('/index.html'):
            paths[key[:-10]] = paths[key]
    return paths


def aggregate(file):
    # This directory is writable by the exporter. Never open a link or stream a device.
    if file.is_symlink():
        raise ValueError()
    flags = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0)
    with os.fdopen(os.open(file, flags), 'rb') as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError()
        raw = stream.read(8193)
    export_portal.validate(raw, int(time.time()))
    return raw


class Handler(BaseHTTPRequestHandler):
    server_version = 'Portal'
    sys_version = ''

    def log_message(self, *args):
        pass  # Do not log URL parameters or form fields.

    def send_error(self, code, *args, **kwargs):
        self.respond(code)

    def respond(self, status, media='text/plain', data=b'', encoded=None, location=None):
        self.send_response(status)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; "
                         "style-src 'self' 'unsafe-inline'; script-src 'self'; "
                         "worker-src 'self' blob:; object-src 'none'; base-uri 'none'; "
                         "frame-ancestors 'none'; form-action 'none'")
        if location:
            self.send_header('Location', location)
        self.send_header('Content-Type', media + ('' if media == 'image/png' else '; charset=utf-8'))
        if encoded:
            self.send_header('Vary', 'Accept-Encoding')
            if 'gzip' in (s.strip().lower() for s in self.headers.get('Accept-Encoding', '').split(',')):
                self.send_header('Content-Encoding', 'gzip')
                data = encoded
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if self.command != 'HEAD' and data:
            self.wfile.write(data)

    def do_GET(self):
        name, sep, query = self.path.partition('?')
        if name == '/' or name + '/' in self.server.assets:
            return self.respond(302, location=(DEFAULT if name == '/' else name + '/') + sep + query)
        if name in COUNTS:
            try:
                raw = aggregate(self.server.public / COUNTS[name])
            except (ValueError, OSError, TypeError, OverflowError, RecursionError, KeyError):
                return self.respond(503)
            return self.respond(200, 'application/json', raw)
        if name not in self.server.assets:
            return self.respond(404)
        return self.respond(200, *self.server.assets[name])

    do_HEAD = do_GET


class Portal(ThreadingHTTPServer):
    request_queue_size = 16

    def __init__(self, release, public, port=18762):
        self.assets = resources(release)
        self.public = public.resolve(strict=True)
        self.slots = threading.BoundedSemaphore(10)
        super().__init__(('127.0.0.1', port), Handler)

    def process_request(self, request, client_address):
        request.settimeout(8)
        self.slots.acquire()
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, *args):
        try:
            super().process_request_thread(*args)
        finally:
            self.slots.release()

    def handle_error(self, *args):
        pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('release', type=Path)
    parser.add_argument('public', type=Path)
    parser.add_argument('--port', type=int, default=18762)
    args = parser.parse_args()
    with Portal(args.release, args.public, args.port) as http:
        http.serve_forever()
