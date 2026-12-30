"""Build a closed public tree from two approved source checkouts (Python 3.10+)."""
import argparse
import hashlib
import json
from pathlib import Path

MAIN = 'dynamic-benchmark'
ATLAS = 'dynamic-benchmark-atlas'
FRONT = 'app.js index.html static_api_shim.js'.split()
SHARED = 'styles.css vendor/plotly.min.js data/static_bundle.json'.split()
ATLAS_ROOT = ('app.mjs feed.mjs graphic.mjs index.html style.css summary.json '
              'overview-en.png overview-zh.png overview-en.svg overview-zh.svg').split()
OVERVIEW = ('aggregate.mjs automatic-view.mjs automatic.mjs feed.mjs graphic.mjs '
            'portal.css portal.mjs receipt.mjs window.mjs').split()
RESEARCH = ('blocks.mjs evaluation.mjs example.json experiments.html experiments.mjs index.html '
            'lab.css lab.mjs paper-view.mjs paper.css paper.html paper.json paper.mjs project.css '
            'project.mjs record.mjs README.md snapshot.bib snapshot.mjs').split()
RECEIPTS = ['index', 'quality',
    '2025375dc7e2989c7d0e6d3fa58d44100fa070f1e284a716ada6dbee7850bf66',
    '446fd994cf13c2c95fe408c21ade58238159c4b73f911fe605a31b521b63366c',
    '4d93e55cd17a974bcfbe71ad0ba8dab107906933408aadf6c52d5915510e8535',
    'de06f72ca7de7e65b03406691c26f04d44fcd80b517e51bb947da4449eea77b2']
PORTAL = (FRONT + ['overview/' + p for p in OVERVIEW] +
          ['overview/receipts/' + p + '.json' for p in RECEIPTS] +
          ['research/' + p for p in RESEARCH])
ENTRIES = {MAIN + '/index.html', ATLAS + '/index.html', ATLAS + '/portal/index.html'}
FILES = {MAIN: PORTAL + SHARED + ['research/summary.mjs', 'overview/portal.png'],
         ATLAS: ATLAS_ROOT + ['portal/' + p for p in PORTAL]}
PUBLIC = frozenset(site + '/' + item for site, entries in FILES.items() for item in entries)
MARKER = b'<meta name="gdelt-input" content="local-ledger-v1">'


def prepare(name, source):
    if not name.endswith('.png'):
        source = source.replace(b'\r\n', b'\n')
    if name in ENTRIES:
        if source.count(b'<head>') != 1 or MARKER in source:
            raise ValueError('Unexpected entry markup')
        source = source.replace(b'<head>', b'<head>\n  ' + MARKER)
    return source


def manifest(files):
    return (json.dumps(files, sort_keys=True, separators=(',', ':')) + '\n').encode()


def build(main, atlas, out):
    out.mkdir(parents=True, exist_ok=False)
    result = {}
    for site, tree in [(MAIN, main), (ATLAS, atlas)]:
        for name in FILES[site]:
            key = site + '/' + name
            src = tree / name
            if src.is_symlink() or not src.resolve(strict=True).is_relative_to(tree.resolve()):
                raise ValueError('Invalid input')
            data = prepare(key, src.read_bytes())
            dest = out / 'site' / key
            dest.parent.mkdir(exist_ok=True, parents=True)
            dest.write_bytes(data)
            result[key] = hashlib.sha256(data).hexdigest()
    raw = manifest(result)
    (out / 'site.json').write_bytes(raw)
    print(len(result), 'assets, manifest SHA-256', hashlib.sha256(raw).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('main', 'atlas', 'output'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    build(args.main, args.atlas, args.output)
