"""Isolated orchestration/failure injection; never invokes Podman, SSH or systemd."""
import importlib.util
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
if sys.platform == 'win32':
    sys.modules['fcntl'] = types.SimpleNamespace()
    # Windows exercises the state machine only; O_NOFOLLOW is a Linux integration boundary.
    import os
    os.O_NOFOLLOW = 0
    os.O_NONBLOCK = 0
spec = importlib.util.spec_from_file_location('upgrade', Path(__file__).with_name('upgrade.py'))
u = importlib.util.module_from_spec(spec)
spec.loader.exec_module(u)


class UpgradeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.sha = 'a' * 40
        self.old = 'sha256:' + 'b' * 64
        self.digest = 'sha256:' + 'c' * 64
        self.archive = self.root / (self.sha + '.tar')
        self.archive.write_bytes(b'isolated-image')
        self.checksum = u.hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.unit = self.root / 'unit'
        self.unit.write_text('old unit')
        for name, value in [('STAGING', self.root), ('STATE', self.root), ('UNIT', self.unit), ('BACKUPS', self.root)]:
            p = patch.object(u, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.calls = []

    def command(self, *args):
        self.calls.append(args)
        if args[:3] == ('podman', 'image', 'inspect'):
            return json.dumps([{'Id': self.digest, 'Architecture': 'amd64', 'Os': 'linux', 'Labels': {'org.opencontainers.image.revision': self.sha}}])
        if args[:2] == ('podman', 'inspect'):
            return self.old if args[-1] == '{{.Image}}' else 'old-version'
        return ''

    def invoke(self, fail=None, approved=True):
        def config(path):
            return 'd' * 64 if path.name == 'acceptance-token' else json.dumps({self.old + '/' + self.sha: 'rollback-safe'} if approved else {})
        with patch.object(u, 'secure', side_effect=config), patch.object(u, 'websocket'), patch.object(u, 'run', side_effect=self.command), patch.object(u, 'backup', side_effect=ValueError() if fail == 'backup' else None, return_value='/var/backups/poke-life/verified.sqlite3'), patch.object(u, 'recreate') as recreate, patch.object(u, 'verify') as verify, patch.object(u.time, 'sleep'):
            if fail == 'recreate':
                recreate.side_effect = [ValueError(), None]
            if fail in ['health', 'authorization']:
                verify.side_effect = [ValueError()] * 15 + [None]
            if fail == 'rollback':
                recreate.side_effect = [ValueError(), ValueError()]
            if fail or not approved:
                with self.assertRaises(ValueError):
                    u.upgrade(self.sha, self.checksum, self.digest)
            else:
                u.upgrade(self.sha, self.checksum, self.digest)
            return recreate.call_args_list

    def test_success(self):
        self.assertEqual(self.invoke()[0].args, (self.digest,))
        audit = next(self.root.glob('*.json'))
        self.assertEqual(json.loads(audit.read_text())['result'], 'success')

    def test_failure_recovery(self):
        for failure in ['recreate', 'health', 'authorization', 'rollback']:
            with self.subTest(failure=failure):
                calls = self.invoke(failure)
                self.assertEqual([call.args for call in calls], [(self.digest,), (self.old,)])

    def test_backup_failure_never_stops_container(self):
        self.assertEqual(self.invoke('backup'), [])

    def test_unknown_compatibility_blocks_before_load(self):
        self.assertEqual(self.invoke(approved=False), [])
        self.assertFalse(any(call[:2] == ('podman', 'load') for call in self.calls))

    def test_bad_checksum_never_recreates(self):
        self.checksum = '0' * 64
        self.assertEqual(self.invoke('checksum'), [])

    def test_wrong_image_identity_never_recreates(self):
        original = self.command
        def bad(*args):
            result = original(*args)
            return result.replace('amd64', 'arm64') if args[:3] == ('podman', 'image', 'inspect') else result
        self.command = bad
        self.assertEqual(self.invoke('identity'), [])

    def test_recreation_regenerates_unit_each_time(self):
        def commands(*args):
            self.calls.append(args)
            if args[:3] == ('podman', 'generate', 'systemd'):
                return '[Service]\nPIDFile=/new/container-' + str(len(self.calls))
            return ''
        with patch.object(u, 'run', side_effect=commands):
            u.recreate(self.digest)
            first = self.unit.read_text()
            u.recreate(self.old)
        self.assertNotEqual(self.unit.read_text(), first)
        self.assertEqual(sum(c[:2] == ('systemctl', 'daemon-reload') for c in self.calls), 2)

    def test_real_sqlite_backup_validation(self):
        def commands(*args):
            if args[:2] == ('systemctl', 'start'):
                with closing(sqlite3.connect(self.root / 'fresh.sqlite3')) as db:
                    db.executescript('CREATE TABLE accounts(id); CREATE TABLE devices(id);')
                return ''
            return 'success'
        with patch.object(u, 'run', side_effect=commands):
            self.assertEqual(u.backup(), str(self.root / 'fresh.sqlite3'))

    def test_no_fresh_backup_rejected(self):
        with patch.object(u, 'run', return_value='success'), self.assertRaises(ValueError):
            u.backup()

    def test_health_requires_exact_status_and_body(self):
        for status, body, valid in [(200, b'ok', True), (200, b'ok\n', False), (201, b'ok', False), (200, b'failed', False)]:
            response = types.SimpleNamespace(status=status, read=lambda _: body)
            context = unittest.mock.MagicMock()
            context.__enter__.return_value = response
            with patch.object(u.urllib.request, 'urlopen', return_value=context):
                if valid:
                    u.health('http://isolated.invalid/health')
                else:
                    with self.assertRaises(ValueError):
                        u.health('http://isolated.invalid/health')

    def test_websocket_auth_and_ready_protocol_without_writes(self):
        import io
        token = 'd' * 64
        key_bytes = b'x' * 16
        key = u.base64.b64encode(key_bytes).decode()
        accept = u.base64.b64encode(u.hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
        for status, frame, valid in [('101 Switching Protocols', b'\x81\x05ready', True), ('401 Unauthorized', b'', False), ('101 Switching Protocols', b'\x81\x05wrong', False)]:
            conn = unittest.mock.MagicMock()
            conn.__enter__.return_value = conn
            conn.makefile.return_value = io.BytesIO((f'HTTP/1.1 {status}\r\nSec-WebSocket-Accept: {accept}\r\n\r\n').encode() + frame)
            tls = unittest.mock.MagicMock()
            tls.wrap_socket.return_value = conn
            with patch.object(u.socket, 'create_connection'), patch.object(u.ssl, 'create_default_context', return_value=tls), patch.object(u.os, 'urandom', return_value=key_bytes):
                if valid:
                    u.websocket(token)
                else:
                    with self.assertRaises(ValueError):
                        u.websocket(token)
            request = conn.sendall.call_args.args[0]
            self.assertIn(b'GET /poke-life/v1/updates HTTP/1.1', request)
            self.assertIn(('Authorization: Bearer ' + token).encode(), request)
            self.assertEqual(conn.sendall.call_count, 1)


if __name__ == '__main__':
    unittest.main()
