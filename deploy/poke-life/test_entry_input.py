import importlib.util
import os
from pathlib import Path
import sys
import unittest


@unittest.skipUnless(sys.platform == 'linux', 'real pipe/select input test requires Linux')
class InputTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location('upgrade', Path(__file__).with_name('upgrade.py'))
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)

    def test_valid_and_invalid(self):
        valid = b'a' * 40 + b' ' + b'b' * 64 + b' ' + b'c' * 64 + b'\n'
        for payload in [valid, b'', valid[:-1], valid + b'x', valid + valid, valid.replace(b'a', b'A'), valid.replace(b' ', b'\t'), valid.replace(b'\n', b'\r\n')]:
            with self.subTest(payload=payload):
                read, write = os.pipe()
                os.write(write, payload)
                os.close(write)
                with os.fdopen(read, 'rb') as stream:
                    if payload == valid:
                        self.assertEqual(self.module.read_identities(stream), ['a' * 40, 'b' * 64, 'c' * 64])
                    else:
                        with self.assertRaises(ValueError): self.module.read_identities(stream)

    def test_open_or_partial_pipe_deadline(self):
        for payload in [b'', b'a' * 40]:
            read, write = os.pipe()
            try:
                os.write(write, payload)
                with os.fdopen(read, 'rb') as stream:
                    with self.assertRaises(ValueError): self.module.read_identities(stream, timeout=0.02)
            finally:
                os.close(write)


if __name__ == '__main__': unittest.main()
