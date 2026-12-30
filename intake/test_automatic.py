"""All upstream and remote Git interactions in this suite are synthetic / local."""
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import automatic as a
import channel
import intake
from test_intake import pack, TS


class Source:
    def __init__(self):
        self.now = TS + 20
        self.head = TS
        self.bad = {}
        self.calls = []
        self.edited = set()

    def clock(self):
        return self.now

    def advance(self, count=1):
        self.head += count * 900
        self.now += count * 900

    def archive(self, k, ts):
        ids = ('1', '3') if (k, ts) not in self.edited else ('4', '5', '6')
        return pack(k, ts, ids=ids)

    def fetch(self, name, limit):
        self.calls.append(name)
        if name == "lastupdate.txt":
            if "index" in self.bad:
                raise self.bad["index"]
            rows = []
            for k, suffix in intake.FILES.items():
                blob = self.archive(k, self.head)
                md5 = hashlib.md5(blob, usedforsecurity=False).hexdigest()
                rows.append(f"{len(blob)} {md5} {intake.BASE}{intake.stamp(self.head)}.{suffix}.zip\n")
            return "".join(rows).encode(), self.now
        k = "events" if "export" in name else "gkg"
        ts = intake.parse(name[:14])
        override = self.bad.get((k, ts))
        if isinstance(override, Exception):
            raise override
        return override or self.archive(k, ts), ts

    def run(self, old=None):
        return a.collect(old, fetch=self.fetch, clock=self.clock)

    def read(self, blob):
        return a.decode(blob, self.now)


class Public(unittest.TestCase):
    def setUp(self):
        self.s = Source()
        # Fixture ZIP timestamps must not change when a test straddles two seconds.
        fixed = patch("zipfile.time.localtime", return_value=(2026, 1, 1, 0, 0, 0, 3, 1, 0))
        fixed.start()
        self.addCleanup(fixed.stop)

    def test_repeated_head_and_no_private_payload(self):
        raw = self.s.run()
        d = self.s.read(raw)
        self.assertEqual(len(d["slots"]), 2)
        self.assertTrue(all(a.complete(s) for s in d["slots"]))
        self.s.now += 120
        self.assertIsNone(self.s.run(raw))
        for token in [b'EDUCATION', b'fingerprint', b'example.invalid', b'pending', b'eligible', b'approval']:
            self.assertNotIn(token, raw)
        for mutate in [lambda x:x.update(score=1),
                       lambda x:x['slots'][-1]['events'].update(url='private'),
                       lambda x:x['slots'][0].update(events={}),
                       lambda x:x['slots'][0]['gkg'].update(rows=True),
                       lambda x:x.update(conflicts=['free text']),
                       lambda x:x.update(status='injected\nbase=bad')]:
            changed = self.s.read(raw)
            mutate(changed)
            with self.assertRaises(ValueError):
                self.s.read(a.seal(changed))
        with self.assertRaises(ValueError):
            self.s.read(raw + b' ')

    def test_recover_single_gap_and_bound_long_catchup(self):
        before = self.s.run()
        self.s.advance()
        self.s.bad['gkg', self.s.head] = HTTPError('', 404, '', {}, None)
        partial = self.s.run(before)
        d = self.s.read(partial)
        self.assertIsNone(d['slots'][-1]['gkg'])
        self.assertEqual(a.latest(d)['batch'], intake.stamp(TS))
        self.s.bad.clear()
        healed = self.s.run(partial)
        self.assertTrue(all(map(a.complete, self.s.read(healed)['slots'])))
        self.s.advance(14)
        self.s.calls.clear()
        half = self.s.run(healed)
        self.assertEqual(len(self.s.calls), a.MAX_DOWNLOADS + 1)
        self.assertEqual(len(self.s.read(half)['slots']), a.LIMIT)
        recovered = half
        for _ in range(2):
            recovered = self.s.run(recovered) or recovered
        self.assertTrue(all(map(a.complete, self.s.read(recovered)['slots'])))

    def test_outage_keeps_source_times_and_freezes_repeated_failures(self):
        before = self.s.run()
        self.s.advance(9)
        self.s.bad['index'] = OSError("private details")
        after = self.s.run(before)
        d = self.s.read(after)
        self.assertEqual(d['status'], 'unavailable')
        self.assertEqual(d['fallback'], a.latest(self.s.read(before)))
        self.assertNotIn(b'private', after)
        self.s.advance()
        self.assertIsNone(self.s.run(after))
        self.s.bad.clear()
        self.assertIsNone(self.s.read(self.s.run(after))['fallback'])

    def test_rate_limit_is_observed_after_restart(self):
        self.s.bad['events',TS] = HTTPError('', 429, '', {'Retry-After':'7200'}, None)
        raw = self.s.run()
        self.assertEqual(self.s.read(raw)['retryAfter'], self.s.now + 7200)
        self.assertEqual(len(self.s.calls), 2)
        self.s.bad.clear()
        self.s.advance(7)
        self.s.calls.clear()
        self.assertIsNone(self.s.run(raw))
        self.assertEqual(self.s.calls, [])
        self.s.advance()
        self.assertEqual(self.s.read(self.s.run(raw))['status'], 'ok')

    def test_conflict_quarantined_and_bad_zip_does_not_become_zero(self):
        old = self.s.run()
        self.s.edited.add(('events',TS))
        issue = self.s.run(old)
        d = self.s.read(issue)
        self.assertEqual(d['conflicts'], [intake.stamp(TS)+':events'])
        self.assertIsNone(d['slots'][-1]['events'])
        self.assertEqual(a.latest(d)['batch'], intake.stamp(TS-900))
        self.s.advance()
        self.s.bad['gkg',self.s.head] = b'not a ZIP'
        d = self.s.read(self.s.run(issue))
        self.assertEqual(d['status'], 'invalid')
        self.assertIsNone(d['slots'][-1]['gkg'])
        self.assertEqual(len(d['conflicts']), 1)

    def test_orphan_ref_only_validated_totals_and_no_stale_writer(self):
        with tempfile.TemporaryDirectory() as base:
            remote = str(Path(base).resolve().as_posix())
            channel.git(remote, 'init', '--bare', '--quiet')
            def use(func, *params):
                with tempfile.TemporaryDirectory() as tmp:
                    return func(tmp, remote, *params)
            self.assertEqual(use(channel.read_head), ('new', None))
            first = self.s.run()
            self.assertTrue(use(channel.publish, 'new', first))
            parent, data = use(channel.read_head)
            self.assertEqual(data, first)
            self.assertFalse(use(channel.publish, parent, data))
            self.s.advance()
            second = self.s.run(first)
            self.assertTrue(use(channel.publish, parent, second))
            self.assertEqual(channel.git(remote, 'show', channel.REF+':previous.json'), first)
            with self.assertRaises(ValueError):
                use(channel.publish, parent, first)
            self.assertEqual(channel.git(remote, 'for-each-ref', '--format=%(refname)').decode().strip(), channel.REF)
            self.assertEqual(channel.git(remote, 'rev-list', '--count', channel.REF).strip(), b'2')
            self.assertEqual(use(channel.read_head)[1], second)
            with self.assertRaises(ValueError):
                use(channel.publish, parent, b'{}\n')
