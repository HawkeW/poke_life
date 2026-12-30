from contextlib import closing, redirect_stdout
import importlib.util
import io
from pathlib import Path
import sqlite3
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('preflight', Path(__file__).with_name('preflight.py'))
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)

class Tests(unittest.TestCase):
    def exercise(self, failure=None):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data, backups = root / 'data', root / 'backups'
            data.mkdir(); backups.mkdir()
            source = data / 'sync.sqlite3'
            source.write_bytes(b'synthetic-live-file-not-opened-by-preflight')
            if failure != 'missing-backup':
                with closing(sqlite3.connect(backups / 'existing.sqlite3')) as db:
                    db.executescript('CREATE TABLE accounts(id); CREATE TABLE devices(id);')
            u = types.SimpleNamespace(DATA=data, BACKUPS=backups, CONFIG=root,
                                      check_layout=Mock(), run=Mock(), verify=Mock())
            u.secure = lambda path: '{}' if path.name == 'compatibility.json' else 'synthetic-token'
            if failure == 'authorization':
                u.verify.side_effect = ValueError('synthetic denied')
            before = {str(path): path.read_bytes() for path in root.rglob('*') if path.is_file()}
            with patch.object(p.os, 'geteuid', return_value=0, create=True), patch.object(sys, 'argv', ['preflight.py']), patch.object(p.importlib.util, 'spec_from_file_location', return_value=types.SimpleNamespace(loader=types.SimpleNamespace(exec_module=Mock()))), patch.object(p.importlib.util, 'module_from_spec', return_value=u), redirect_stdout(io.StringIO()):
                if failure:
                    with self.assertRaises(ValueError): p.main()
                else: p.main()
            after = {str(path): path.read_bytes() for path in root.rglob('*') if path.is_file()}
            self.assertEqual(before, after)
            for call in u.run.call_args_list:
                self.assertIn(call.args[0], ['visudo', 'systemctl'])
                self.assertNotIn('start', call.args)
                self.assertNotIn('stop', call.args)
            if failure == 'missing-backup': u.verify.assert_not_called()
            else: u.verify.assert_called_once_with('synthetic-token')

    def test_success_preserves_all_file_bytes_and_creates_no_wal_or_shm(self): self.exercise()
    def test_missing_backup_blocks(self): self.exercise('missing-backup')
    def test_authorization_failure_does_not_deploy(self): self.exercise('authorization')

if __name__ == '__main__': unittest.main()
