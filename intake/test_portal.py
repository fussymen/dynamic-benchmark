import hashlib
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import export_portal as view
import automatic
import intake
from test_intake import TS, pack


class Portal(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.ledger = self.dir / 'in.sqlite'
        self.latest = self.dir / 'latest.json'
        self.previous = self.dir / 'previous.json'
        self.db = intake.connect(self.ledger)
        self.addCleanup(self.db.close)
        self.insert(TS)

    def insert(self, ts, kinds=('events', 'gkg')):
        with patch("intake.time.time", return_value=ts + 1):
            for k in kinds:
                intake.ingest(self.db, k, ts, pack(k, ts), ts)

    def run_export(self, now=TS + 5):
        return view.export(self.ledger, self.dir, now)

    def test_read_only_explicit_fields_unchanged(self):
        before = self.ledger.read_bytes()
        self.assertTrue(self.run_export())
        raw = self.latest.read_bytes()
        self.assertEqual(raw, self.previous.read_bytes())
        self.assertFalse(self.run_export(TS + 110))
        self.assertEqual(before, self.ledger.read_bytes())
        with self.assertRaises(ValueError):
            automatic.decode(raw, TS + 6)
        data = view.validate(raw, TS + 6)
        self.assertEqual(data['schema'], 'gdelt-ledger-window/1')
        self.assertEqual(data['slots'][0]['gkg']['distinct'], 2)
        self.assertEqual(json.loads(raw)['sha256'], hashlib.sha256(automatic.compact(data)).hexdigest())
        for term in (b'pending', b'eligible', b'private', b'example.invalid', b'EDUCATION', b'fingerprint'):
            self.assertNotIn(term, raw)
        with sqlite3.connect(':memory:') as tx:
            self.db.backup(tx)
            tx.set_authorizer(lambda action, table, *rest: sqlite3.SQLITE_DENY
                              if action == sqlite3.SQLITE_READ and table == 'pending' else sqlite3.SQLITE_OK)
            self.assertEqual(view.project(tx, TS + 5), data)
            with self.assertRaises(sqlite3.OperationalError):
                tx.execute('DELETE FROM jobs')
        tx.close()

    def test_gap_repair_conflict_and_quarantine(self):
        self.run_export()
        old = self.latest.read_bytes()
        self.insert(TS + 900, ['events'])
        self.run_export(TS + 904)
        d = view.validate(self.latest.read_bytes(), TS + 904)
        self.assertEqual(old, self.previous.read_bytes())
        self.assertEqual(d['status'], 'unavailable')
        self.assertIsNone(d['slots'][-1]['gkg'])
        self.insert(TS + 900, ['gkg'])
        self.run_export(TS + 905)
        self.assertEqual(json.loads(self.latest.read_bytes())['data']['status'], 'ok')
        with self.db:
            self.db.execute("INSERT INTO conflicts VALUES('events',?,?)", (TS+900, TS+906))
        self.run_export(TS + 906)
        d = view.validate(self.latest.read_bytes(), TS + 906)
        self.assertEqual(d['conflicts'], [intake.stamp(TS+900)+':events'])
        self.assertEqual(self.latest.read_bytes(), self.previous.read_bytes())
        self.assertEqual(automatic.latest(d)['batch'], intake.stamp(TS))

    def test_outage_and_isolation(self):
        self.run_export()
        now = TS + 10 * 900
        with self.db:
            self.db.execute("INSERT INTO jobs(kind,ts,failures,due,error) VALUES('index',0,1,?,'HTTP429')",
                            (now + 3600,))
        self.run_export(now)
        d = view.validate(self.latest.read_bytes(), now)
        self.assertEqual((d['status'], len(d['slots'])), ('limited', 8))
        self.assertEqual(d['fallback']['batch'], intake.stamp(TS))
        self.assertNotIn(b'HTTP429', self.latest.read_bytes())
        good = self.latest.read_bytes()
        with self.db:
            self.db.execute("UPDATE batches SET sha='not-an-archive'")
        with self.assertRaises(ValueError):
            self.run_export(now + 1)
        self.assertEqual(good, self.latest.read_bytes())
        with self.assertRaises(sqlite3.OperationalError):
            view.export(self.dir/'missing', self.dir, now)
        self.assertFalse((self.dir/'missing').exists())
        self.assertEqual(good, self.latest.read_bytes())

    def test_damage_and_missing_backup_repaired(self):
        self.run_export()
        checked = self.latest.read_bytes()
        self.latest.write_bytes(b'invalid')
        self.run_export(TS + 6)
        self.assertEqual(self.previous.read_bytes(), checked)
        self.previous.unlink()
        self.run_export(TS + 7)
        self.assertEqual(self.latest.read_bytes(), self.previous.read_bytes())
