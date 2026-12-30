import base64
import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('initialize', Path(__file__).with_name('initialize-upgrade.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class Tests(unittest.TestCase):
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
