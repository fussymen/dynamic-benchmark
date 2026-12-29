import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import intake
import window

START = intake.parse('20260101000000')


class WindowTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'ledger.sqlite'
        self.db = intake.connect(self.path)
        self.addCleanup(self.db.close)
        with self.db:
            for kind in ('events','gkg'):
                self.db.execute('INSERT INTO cursors VALUES (?,?)', (kind, START+900))
                for ts in (START, START+900):
                    self.db.execute('INSERT INTO batches VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                        (kind,ts,ts,ts,'b'*64,777,11,10,0,5,'a'*32,intake.VERSION))
            self.db.execute('INSERT INTO pending VALUES (?,?,?)',(b'secret-tag','gkg',START))

    def test_export_read_only_and_public_allowlist(self):
        before = self.path.read_bytes()
        with patch.object(window.time,'time',return_value=START+900):
            raw = window.export(self.path)
        self.assertEqual(self.path.read_bytes(),before)
        self.assertEqual(len(json.loads(raw)['slots']),2)
        for token in (b'eligible', b'error', b'pending', b'fingerprint', b'secret-tag', b'777'):
            self.assertNotIn(token,raw)
        missing = self.path.with_name('no.sqlite')
        with self.assertRaises(sqlite3.OperationalError):
            window.export(missing)
        self.assertFalse(missing.exists())

    def test_gap_quarantine_and_unscheduled_tail(self):
        with self.db:
            self.db.execute("INSERT INTO conflicts VALUES('events',?,?)",(START+900,START+930))
        slots=window.snapshot(self.db,START+1800)['slots']
        self.assertEqual(len(slots),3)
        self.assertIsNone(slots[1]['events'])
        self.assertIsNotNone(slots[1]['gkg'])
        self.assertIsNone(slots[2]['events'])
        self.assertIsNone(slots[2]['gkg'])

    def test_missing_start_and_bounded_backlog(self):
        with self.db:
            self.db.execute("INSERT INTO jobs(kind,ts) VALUES ('gkg',?)",(START-900,))
        self.assertEqual(window.snapshot(self.db,START+900)['first'],window.stamp(START-900))
        report=window.snapshot(self.db,START+24*900)
        self.assertEqual(len(report['slots']),8)
        self.assertEqual(report['slots'][0]['batch'],window.stamp(START+17*900))
        self.assertTrue(all(slot['events'] is None for slot in report['slots']))

    def test_mixed_version_and_uninitialized_source_fail_closed(self):
        with self.db:
            self.db.execute("UPDATE batches SET version='legacy' WHERE kind='events'")
        with self.assertRaises(ValueError):
            window.snapshot(self.db,START+900)
        with self.db:
            self.db.execute("DELETE FROM cursors WHERE kind='events'")
        with self.assertRaises(ValueError):
            window.snapshot(self.db,START+900)
