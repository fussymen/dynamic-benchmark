"""Run the actual loopback reader against a disposable closed release."""
import gzip
import http.client
from pathlib import Path
import sys
import tempfile
import threading
import unittest

import automatic
import export_portal
import intake
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'hosting'))
import build
import server
import verify


class Reader(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = root = Path(temp.name)
        for site, entries in build.FILES.items():
            for name in entries:
                path = root / site / name
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(b'<head>\r\n' + b'a' * 2048)
        self.public = root/'public'
        self.public.mkdir()
        self.release = root/'release'
        build.build(root/build.MAIN, root/build.ATLAS, self.release)
        http = server.Portal(self.release, self.public, 0)
        self.http = http
        self.addCleanup(http.server_close)
        thread = threading.Thread(target=http.serve_forever, args=(0.01,))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(http.shutdown)

    def req(self, path, method='GET', **headers):
        with_client = http.client.HTTPConnection(*self.http.server_address, timeout=3)
        try:
            with_client.request(method, path, headers=headers)
            response = with_client.getresponse()
            return response.status, response.headers, response.read()
        finally:
            with_client.close()

    def test_closed_tree_and_redirects(self):
        self.assertEqual(self.http.server_address[0], '127.0.0.1')
        for path in build.ENTRIES:
            status, headers, data = self.req('/' + path[:-10], **{'Accept-Encoding': 'gzip'})
            self.assertEqual(status, 200)
            self.assertIn(build.MARKER, gzip.decompress(data))
            self.assertIn("connect-src 'self'", headers['Content-Security-Policy'])
        self.assertEqual(self.req('/?lang=en')[1]['Location'], '/dynamic-benchmark/?lang=en')
        self.assertEqual(self.req('/dynamic-benchmark-atlas/portal')[1]['Location'],
                         '/dynamic-benchmark-atlas/portal/')
        for path in ('/site.json', '/intake/intake.py', '/ledger.sqlite', '/counts/',
                     '/dynamic-benchmark/research/paper_import.py', '/dynamic-benchmark/.git/config',
                     '/dynamic-benchmark/%2e%2e/site.json', '/counts/anything.json'):
            self.assertEqual(self.req(path)[0], 404)
        self.assertEqual(self.req('/dynamic-benchmark/', 'HEAD')[2], b'')
        self.assertGreaterEqual(self.req('/api/submit', 'POST')[0], 400)
        (self.release/'site'/next(iter(build.PUBLIC))).write_bytes(b'changed')
        with self.assertRaises(ValueError):
            server.resources(self.release)

    def test_serve_only_validated_files(self):
        latest = self.public / 'latest.json'
        endpoint = '/counts/latest.json'
        self.assertEqual(self.req(endpoint)[0], 503)
        ts = 1767225600
        slot = dict(batch=intake.stamp(ts), events=None, gkg=None, schema=1)
        data = dict(schema=export_portal.SCHEMA, source=automatic.SOURCE, asOf=ts, status='unavailable',
                    conflicts=[], retryAfter=0, slots=[slot], fallback=None)
        valid = automatic.seal(data)
        (self.public / 'previous.json').write_bytes(valid)
        for invalid in (b'x'*9000, b'bad', automatic.seal(dict(data, private='unpublished')),
                        automatic.seal(dict(data, schema=automatic.SCHEMA))):
            latest.write_bytes(invalid)
            status, _, body = self.req(endpoint)
            self.assertEqual((status, body), (503, b''))
            self.assertEqual(self.req('/counts/previous.json')[2], valid)
        latest.write_bytes(valid)
        status, headers, body = self.req(endpoint + '?cache=1')
        self.assertEqual((status, headers['Cache-Control'], body), (200, 'no-store', valid))
        verify.verify(self.release, self.http.server_port)
