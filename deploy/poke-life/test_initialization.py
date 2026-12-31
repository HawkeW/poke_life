import base64
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('initialize', Path(__file__).with_name('initialize-upgrade.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class Tests(unittest.TestCase):
    def test_locked_account_status(self):
        for text in ['poke-deploy L 2026-12-31 0 99999 7 -1\n', 'poke-deploy LK 2026-12-31 0 99999 7 -1 (Password locked.)\n']:
            with patch.object(module.subprocess, 'run', return_value=SimpleNamespace(returncode=0, stdout=text, stderr='')) as run:
                module.require_locked_account('poke-deploy')
                self.assertEqual(run.call_args.kwargs['env']['LC_ALL'], 'C')
                self.assertEqual(run.call_args.kwargs['env']['LANG'], 'C')
        invalid = ['other L 2026-12-31 0 99999 7 -1', 'poke-deploy PS 2026-12-31 0 99999 7 -1', 'poke-deploy NP 2026-12-31 0 99999 7 -1', 'poke-deploy P 2026-12-31 0 99999 7 -1', 'poke-deploy X 2026-12-31 0 99999 7 -1', 'poke-deploy LK', 'poke-deploy L 2026-12-31 0 99999 7 -1\nextra', 'poke-deploy LK 2026-12-31 0 99999 7 -1 (unknown)', 'poke-deploy L 2026-12-31 0 99999 7 -1 extra']
        for text, code, error in [(text, 0, '') for text in invalid] + [('poke-deploy L 2026-12-31 0 99999 7 -1', 1, ''), ('poke-deploy L 2026-12-31 0 99999 7 -1', 0, 'warning')]:
            with self.subTest(text=text, code=code, error=error), patch.object(module.subprocess, 'run', return_value=SimpleNamespace(returncode=code, stdout=text, stderr=error)):
                with self.assertRaises(ValueError): module.require_locked_account('poke-deploy')
    def test_explicit_public_key_and_reject_private_or_options(self):
        blob = base64.b64encode(b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20' + b'x' * 32).decode()
        self.assertTrue(module.public_key('ssh-ed25519 ' + blob).startswith('restrict ssh-ed25519 '))
        for value in ['PRIVATE KEY', 'restrict ssh-ed25519 ' + blob, 'ssh-ed25519 invalid', 'ssh-ed25519 ' + blob + '\nsecond-key']:
            with self.assertRaises(ValueError):
                module.public_key(value)

    def test_conflicting_file_never_overwritten(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'entry'
            path.write_bytes(b'old')
            with self.assertRaises(ValueError):
                module.existing_file(path, b'new', 0o600)
            self.assertEqual(path.read_bytes(), b'old')

if __name__ == '__main__':
    unittest.main()
