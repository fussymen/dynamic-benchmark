import hashlib
import io
import json
import sqlite3
import unittest
import zipfile
from unittest.mock import patch
from urllib.error import HTTPError

import intake as m

TS = m.parse('20260101123000')
K = m.stamp(TS)


def pack(kind='events', ts=TS, ids=('1', '1', '2'), *, columns=None, name=None):
    b = io.BytesIO()
    key = m.stamp(ts)
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        rows = []
        for i in ids:
            if kind == 'events':
                f = [i] + ['']*58 + [key, '']
            else:
                f = [key+'-'+i, key, '1', 'example.invalid', 'https://example.invalid/'+i,
                     '', '', 'EDUCATION;'] + ['']*19
            rows.append('\t'.join(f[:columns])+'\n')
        z.writestr(name or key+'.'+m.FILES[kind], ''.join(rows))
    return b.getvalue()


class Ledger(unittest.TestCase):
    def setUp(self):
        self.db = m.connect(':memory:')
        self.addCleanup(self.db.close)

    def count(self, table):
        return self.db.execute('SELECT count(*) FROM '+table).fetchone()[0]

    def test_manifest_quarter_and_source(self):
        line = ('7 ' + 'b'*32 + ' http://data.gdeltproject.org/gdeltv2/'+K+'.export.CSV.zip\n').encode()
        self.assertEqual(m.manifest(line, 'events', TS), (TS, 7, 'b'*32))
        for bad in (line*2, line.replace(b'org', b'net'), line.replace(b'1230', b'1231')):
            with self.assertRaises(ValueError):
                m.manifest(bad, 'events', TS)
        with self.assertRaises(ValueError):
            m.manifest(line, 'events', TS-1800)

    def test_count_retry_change_and_private_queue(self):
        for kind in m.FILES:
            raw = pack(kind)
            self.assertEqual(m.ingest(self.db, kind, TS, raw, TS), 'stored')
            self.assertEqual(m.ingest(self.db, kind, TS, raw, TS), 'duplicate')
            with self.assertRaises(ValueError):
                m.ingest(self.db, kind, TS, pack(kind, ids=['3']), TS)
        self.assertEqual(self.count('pending'), 2)
        public = m.receipt(self.db)
        d = json.loads(public)
        self.assertEqual(set(d), {'schema', 'batch', 'events', 'gkg'})
        self.assertEqual((d['events']['rows'], d['events']['distinct']), (3, 2))
        for text in ('example.invalid', 'EDUCATION', 'pending', 'fingerprint'):
            self.assertNotIn(text, public)
        m.ingest(self.db, 'gkg', TS+900, pack('gkg', TS+900), TS+900)
        self.assertEqual(m.receipt(self.db), public)
        self.assertEqual(self.count('pending'), 2)

    def test_review_budget_and_atomic_failure(self):
        raw = pack('gkg', ids=list(map(str, range(25))))
        self.db.execute("CREATE TRIGGER stop BEFORE INSERT ON pending BEGIN SELECT RAISE(ABORT,'test'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            m.ingest(self.db, 'gkg', TS, raw, TS)
        self.assertEqual(self.count('batches'), 0)
        self.db.execute('DROP TRIGGER stop')
        m.ingest(self.db, 'gkg', TS, raw, TS)
        self.assertEqual(self.count('pending'), 8)

    def test_archive_safety(self):
        for bad in (pack(columns=60), pack(ids=('z',)), pack(name='../other'),
                    pack(ids=()), pack(ts=TS+900, name=K+'.export.CSV')):
            with self.assertRaises(ValueError):
                m.ingest(self.db, 'events', TS, bad, TS)
        raw = pack()
        for expected in ((0, 'f'*32), (len(raw), 'f'*32)):
            with self.assertRaises(ValueError):
                m.ingest(self.db, 'events', TS, raw, TS, expected)
        with self.assertRaises(zipfile.BadZipFile):
            m.ingest(self.db, 'events', TS, b'nonsense', TS)
        self.assertEqual(self.count('batches'), 0)

    def test_checkpoint_and_gaps(self):
        m.plan(self.db, 'events', TS, 1, 'f'*32)
        m.plan(self.db, 'events', TS+201*900, 1, 'f'*32)
        self.assertEqual(self.count('jobs'), 98)
        for _ in range(3):
            m.plan(self.db, 'events', TS+201*900, 1, 'f'*32)
        self.assertEqual(self.count('jobs'), 203)
        self.assertEqual(self.db.execute('SELECT min(ts), max(ts) FROM jobs').fetchone(),
                         (TS-900, TS+201*900))
        m.ingest(self.db, 'events', TS, pack(), TS)
        self.assertEqual(self.count('jobs'), 202)
        m.plan(self.db, 'events', TS, 1, 'f'*32)
        self.assertEqual(self.count('conflicts'), 1)

    @patch.object(m, 'limited', side_effect=lambda fn, *args: fn(*args))
    @patch.object(m.shutil, 'disk_usage')
    @patch.object(m.time, 'time')
    @patch.object(m, 'fetch')
    def test_failed_file_isolated_then_recovers(self, fetch, now, disk, limit):
        disk.return_value.free = 4*1024*m.MB
        now.return_value = TS
        def network(name, cap):
            if name == 'lastupdate.txt':
                lines = []
                for k in m.FILES:
                    raw = pack(k)
                    lines.append(f"{len(raw)} {hashlib.md5(raw,usedforsecurity=False).hexdigest()} "
                                 f"{m.BASE}{K}.{m.FILES[k]}.zip\n")
                return ''.join(lines).encode(), TS
            if name.startswith(K+'.export.') and now.return_value == TS:
                raise HTTPError('', 404, 'missing', {}, None)
            ts = m.parse(name[:14])
            return pack('events' if '.export.' in name else 'gkg', ts), ts
        # Fix ZIP header times for repeated fake downloads.
        with patch('zipfile.time.localtime', return_value=(2026,1,1,12,0,0,0,0,0)):
            fetch.side_effect = network
            m.tick(self.db)
            self.assertEqual(self.count('batches'), 3)
            self.assertEqual(self.count('jobs'), 1)
            now.return_value += 299
            m.tick(self.db)
            self.assertEqual(self.count('batches'), 3)
            now.return_value += 1
            m.tick(self.db)
            self.assertEqual(self.count('batches'), 4)
            self.assertEqual(self.count('jobs'), 0)
            self.assertEqual(json.loads(m.receipt(self.db))['batch'], K)

    def test_throttle_and_no_leak(self):
        err = HTTPError('', 429, 'ignored', {'Retry-After': '7200'}, None)
        with patch.object(m.time, 'time', return_value=TS):
            m.fail(self.db, 'events', TS, err)
            with patch.object(m, 'fetch') as network:
                m.tick(self.db)
                network.assert_not_called()
        self.assertEqual(self.db.execute("SELECT due FROM jobs WHERE kind='index'").fetchone()[0],
                         TS+7200)

    def test_partial_manifest_does_not_block_other_table(self):
        line = ('7 ' + 'b'*32 + ' http://data.gdeltproject.org/gdeltv2/'+K+'.gkg.csv.zip\n').encode()
        with patch.object(m, 'limited', side_effect=[(line, TS), 'stub', 'stub']), \
                patch.object(m.shutil, 'disk_usage') as disk:
            disk.return_value.free = 4*1024*m.MB
            m.tick(self.db)
        self.assertEqual(self.db.execute("SELECT kind FROM cursors").fetchall(), [('gkg',)])
        self.assertEqual(self.db.execute("SELECT kind FROM jobs WHERE ts=0").fetchall(), [('events',)])


if __name__ == '__main__':
    unittest.main()
