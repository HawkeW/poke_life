"""Isolated orchestration/failure injection; never invokes Podman, SSH or systemd."""
import importlib.util
from contextlib import closing
import json
import errno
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
        self.old = 'b' * 64
        self.digest = 'c' * 64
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
            return json.dumps([{'Id': self.old if args[-1] == self.old else self.digest, 'Digest': 'sha256:' + 'e' * 64, 'Architecture': 'amd64', 'Os': 'linux', 'Labels': {'org.opencontainers.image.revision': self.sha}}])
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

    def test_config_ids_normalize_docker_and_podman_but_not_manifest_field(self):
        for value in [self.digest, 'sha256:' + self.digest]:
            self.assertEqual(u.config_id(value), self.digest)
        for value in ['', 'SHA256:' + self.digest, 'sha256:' + 'A' * 64, 'c' * 63, self.digest + '\n', 'registry/image@sha256:' + self.digest]:
            with self.assertRaises(ValueError):
                u.config_id(value)
        original = self.command
        def prefixed(*args):
            result = original(*args)
            if args[:3] == ('podman', 'image', 'inspect'):
                obj = json.loads(result)[0]
                obj['Id'] = 'sha256:' + obj['Id']
                obj['Digest'] = 'sha256:' + 'e' * 64
                return json.dumps([obj])
            return 'sha256:' + result if args[-1] == '{{.Image}}' else result
        self.command = prefixed
        self.assertEqual(self.invoke()[0].args, (self.digest,))

    def test_blackbox_podman_bare_ids_accept_docker_prefixed_input(self):
        bare = self.digest
        self.digest = 'sha256:' + bare
        original = self.command
        def podman(*args):
            result = original(*args)
            if args[:3] == ('podman', 'image', 'inspect'):
                obj = json.loads(result)[0]
                obj['Id'] = obj['Id'].removeprefix('sha256:')
                return json.dumps([obj])
            return result
        self.command = podman
        self.assertEqual(self.invoke()[0].args, (bare,))

    def test_blackbox_audit_io_failure_does_not_skip_recovery(self):
        # Inject at file API, shared by the old direct write_text and new atomic writer.
        self.digest = 'sha256:' + self.digest
        open_file = Path.open
        for number in [errno.ENOSPC, errno.EIO, errno.EROFS]:
            original = RuntimeError('private original')
            class Sink:
                def __init__(self, output):
                    self.output = output
                def __enter__(self):
                    return self
                def __exit__(self, *args):
                    return self.output.__exit__(*args)
                def write(self, text):
                    if json.loads(text)['result'] != 'preflight':
                        raise OSError(number, 'private path')
                    return self.output.write(text)
                def flush(self):
                    return self.output.flush()
                def fileno(self):
                    return self.output.fileno()
            def injected(path, mode='r', *args, **kwargs):
                output = open_file(path, mode, *args, **kwargs)
                return Sink(output) if mode == 'w' and path.suffix in ('.json', '.partial') else output
            with self.subTest(errno=number), patch.object(Path, 'open', injected), patch.object(u, 'journal_event', create=True), patch.object(u, 'secure', side_effect=lambda path: 'd' * 64 if path.name == 'acceptance-token' else json.dumps({self.old + '/' + self.sha: 'rollback-safe'})), patch.object(u, 'websocket'), patch.object(u, 'run', side_effect=self.command), patch.object(u, 'backup', return_value='verified'), patch.object(u, 'recreate', side_effect=[original, None]) as recreate, patch.object(u, 'wait_verify'):
                with self.assertRaises(RuntimeError) as caught:
                    u.upgrade(self.sha, self.checksum, self.digest)
                self.assertIs(caught.exception, original)
                self.assertEqual(recreate.call_count, 2)

    def test_audit_storage_errors_do_not_prevent_compatible_rollback(self):
        for number in [errno.ENOSPC, errno.EIO, errno.EROFS]:
            original = ValueError('sensitive original message')
            def write(record, data):
                if data['result'] != 'preflight':
                    raise OSError(number, 'sensitive disk path')
            with self.subTest(errno=number), patch.object(u, 'persist_audit', side_effect=write), patch.object(u, 'journal_event') as journal, patch.object(u, 'secure', side_effect=lambda path: 'd' * 64 if path.name == 'acceptance-token' else json.dumps({self.old + '/' + self.sha: 'rollback-safe'})), patch.object(u, 'websocket'), patch.object(u, 'run', side_effect=self.command), patch.object(u, 'backup', return_value='verified'), patch.object(u, 'recreate', side_effect=[original, None]) as recreate, patch.object(u, 'wait_verify'):
                with self.assertRaises(ValueError) as caught:
                    u.upgrade(self.sha, self.checksum, self.digest)
                self.assertIs(caught.exception, original)
                self.assertEqual([c.args for c in recreate.call_args_list], [(self.digest,), (self.old,)])
                self.assertTrue(journal.called)
                self.assertNotIn('sensitive', str(journal.call_args_list))

    def test_required_audit_failure_blocks_before_switch(self):
        for number in [errno.ENOSPC, errno.EIO, errno.EROFS]:
            for checkpoint in [1, 2]:
                writes = 0
                def write(record, data):
                    nonlocal writes
                    writes += 1
                    if writes >= checkpoint:
                        raise OSError(number, 'disk')
                with self.subTest(errno=number, checkpoint=checkpoint), patch.object(u, 'persist_audit', side_effect=write), patch.object(u, 'journal_event'), patch.object(u, 'secure', side_effect=lambda path: 'd' * 64 if path.name == 'acceptance-token' else json.dumps({self.old + '/' + self.sha: 'rollback-safe'})), patch.object(u, 'websocket'), patch.object(u, 'run', side_effect=self.command), patch.object(u, 'backup', return_value='verified'), patch.object(u, 'recreate') as recreate:
                    with self.assertRaises(OSError):
                        u.upgrade(self.sha, self.checksum, self.digest)
                    recreate.assert_not_called()

    def test_audit_and_journal_failure_preserve_original_even_if_rollback_fails(self):
        original = RuntimeError('original sensitive')
        with patch.object(u, 'persist_audit', side_effect=lambda record, data: None if data['result'] == 'preflight' else (_ for _ in ()).throw(OSError(errno.ENOSPC, 'private'))), patch.object(u, 'journal_event', side_effect=OSError(errno.EIO, 'journal')), patch.object(u, 'secure', side_effect=lambda path: 'd' * 64 if path.name == 'acceptance-token' else json.dumps({self.old + '/' + self.sha: 'rollback-safe'})), patch.object(u, 'websocket'), patch.object(u, 'run', side_effect=self.command), patch.object(u, 'backup', return_value='verified'), patch.object(u, 'recreate', side_effect=[original, ValueError('recovery')]) as recreate:
            with self.assertRaises(RuntimeError) as caught:
                u.upgrade(self.sha, self.checksum, self.digest)
            self.assertIs(caught.exception, original)
            self.assertEqual(recreate.call_count, 2)

    def test_incompatible_approval_never_switches_even_with_audit_failure(self):
        with patch.object(u, 'persist_audit', side_effect=OSError(errno.EROFS, 'disk')), patch.object(u, 'journal_event'), patch.object(u, 'secure', side_effect=lambda path: 'd' * 64 if path.name == 'acceptance-token' else json.dumps({self.old + '/' + self.sha: 'incompatible'})), patch.object(u, 'websocket'), patch.object(u, 'run', side_effect=self.command), patch.object(u, 'recreate') as recreate:
            with self.assertRaisesRegex(ValueError, 'compatibility'):
                u.upgrade(self.sha, self.checksum, self.digest)
            recreate.assert_not_called()

    def test_first_install_0700_layout_prepares_traversal_after_sealing_legacy_files(self):
        staging = self.root / 'staging'
        staging.mkdir()
        uid, gid = 23456, 23457
        metadata = {}
        for path in [self.root, *self.root.iterdir(), *self.root.parents]:
            directory = path.is_dir()
            mode = 0o755 if path in self.root.parents else (0o700 if directory else 0o644)
            metadata[path] = types.SimpleNamespace(st_mode=(u.stat.S_IFDIR if directory else u.stat.S_IFREG) | mode, st_uid=0, st_gid=0)
        changes = []
        def chmod(path, mode):
            changes.append((path, mode))
            metadata[path].st_mode = u.stat.S_IFMT(metadata[path].st_mode) | mode
        def chown(path, owner, group):
            metadata[path].st_uid, metadata[path].st_gid = owner, group
        with patch.object(Path, 'lstat', lambda path: metadata[path]), patch.object(Path, 'stat', lambda path, **kwargs: metadata[path]), patch.object(Path, 'chmod', chmod), patch.object(u.os, 'chown', side_effect=chown, create=True), patch.object(u, 'run') as commands:
            with self.assertRaisesRegex(ValueError, 'parent'):
                u.check_layout(self.root, (uid, gid))
            u.prepare_layout(self.root, (uid, gid))
            u.check_layout(self.root, (uid, gid))
            self.assertEqual(changes[-1], (self.root, 0o710))
            self.assertEqual(metadata[self.unit].st_mode & 0o077, 0)
            self.assertEqual(metadata[staging].st_uid, uid)
            self.assertTrue(any(call.args[:2] == ('setfacl', '-b') for call in commands.call_args_list))
            metadata[self.unit].st_mode |= 0o004
            with self.assertRaisesRegex(ValueError, 'root-only'):
                u.check_layout(self.root, (uid, gid))

    def test_nonempty_old_staging_is_not_exposed_or_modified(self):
        staging = self.root / 'staging'
        staging.mkdir()
        (staging / 'legacy-secret').write_text('fixture')
        original = Path.lstat
        def root_owned(path):
            info = original(path)
            return types.SimpleNamespace(st_mode=info.st_mode & ~0o022, st_uid=0, st_gid=0)
        with patch.object(Path, 'lstat', root_owned), patch.object(u, 'run') as commands, patch.object(u.os, 'chown', create=True) as chown:
            with self.assertRaisesRegex(ValueError, 'archive old staging'):
                u.prepare_layout(self.root, (23456, 23457))
            commands.assert_not_called()
            chown.assert_not_called()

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

    def test_manifest_digest_is_not_a_config_id_substitute(self):
        original = self.command
        def wrong(*args):
            result = original(*args)
            if args[:3] == ('podman', 'image', 'inspect') and args[-1] != self.old:
                identity = json.loads(result)[0]
                identity.update(Id='e' * 64, Digest='sha256:' + self.digest)
                return json.dumps([identity])
            return result
        self.command = wrong
        self.assertEqual(self.invoke('identity'), [])

    def test_invalid_old_id_rejected_before_load_or_recreate(self):
        original = self.command
        self.command = lambda *args: 'invalid-old-id' if args[-1] == '{{.Image}}' else original(*args)
        self.assertEqual(self.invoke('identity'), [])
        self.assertFalse(any(call[:2] == ('podman', 'load') for call in self.calls))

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
