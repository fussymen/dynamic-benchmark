"""Check the complete loopback HTTP release without reading the receiver or making external requests."""
import argparse
import hashlib
import http.client
from pathlib import Path
import time

from server import build, export_portal, resources


def verify(release, port=18762):
    paths = resources(release)

    def check(url, code=200, method='GET'):
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=8)
        try:
            conn.request(method, url)
            response = conn.getresponse()
            body = response.read()
            if (response.status != code or response.getheader('Cache-Control') != 'no-store'
                    or ((code != 200 or method == 'HEAD') and body)):
                raise ValueError('Unexpected response')
            return body
        finally:
            conn.close()

    for url, (_, raw, _) in paths.items():
        if check(url) != raw:
            raise ValueError('Unexpected static content')
    check('/?lang=en', 302)
    check('/dynamic-benchmark/', method='HEAD')
    for path in ('/site.json', '/counts/', '/ledger.sqlite', '/intake/intake.py'):
        check(path, 404)
    check('/api/submit', 501, 'POST')
    print(len(build.PUBLIC), 'assets', hashlib.sha256((release / 'site.json').read_bytes()).hexdigest())
    for name in ('latest', 'previous'):
        raw = check('/counts/' + name + '.json')
        data = export_portal.validate(raw, int(time.time()))
        last = export_portal.window.latest(data)
        print(name, data['status'], last and last['batch'], data['asOf'],
              hashlib.sha256(export_portal.window.compact(data)).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('release', type=Path)
    parser.add_argument('--port', type=int, default=18762)
    args = parser.parse_args()
    verify(args.release, args.port)
