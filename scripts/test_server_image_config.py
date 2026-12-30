import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('image', Path(__file__).with_name('server-image-config.py'))
image = importlib.util.module_from_spec(spec)
spec.loader.exec_module(image)


class ArchiveIdentity(unittest.TestCase):
    def test_valid_and_rejections(self):
        raw = b'{"os":"linux","architecture":"amd64"}'
        digest = hashlib.sha256(raw).hexdigest()
        name = 'blobs/sha256/' + digest
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'image.tar'
            for case in ['valid', 'duplicate-entry', 'multiple-images', 'wrong-hash', 'symlink', 'duplicate-json']:
                with self.subTest(case=case):
                    manifest = [{'Config': name}]
                    if case == 'multiple-images': manifest *= 2
                    entries = [('manifest.json', json.dumps(manifest).encode()), (name, raw)]
                    if case == 'wrong-hash': entries[1] = (name, raw + b' ')
                    if case == 'duplicate-entry': entries.append((name, raw))
                    if case == 'duplicate-json': entries[0] = ('manifest.json', ('[{"Config":"x","Config":"'+name+'"}]').encode())
                    with tarfile.open(path, 'w') as archive:
                        for entry_name, content in entries:
                            entry = tarfile.TarInfo(entry_name)
                            entry.size = len(content)
                            if case == 'symlink' and entry_name == name:
                                entry.type = tarfile.SYMTYPE
                            archive.addfile(entry, io.BytesIO(content))
                    if case == 'valid': self.assertEqual(image.config_id(path), digest)
                    else:
                        with self.assertRaises(ValueError): image.config_id(path)


if __name__ == '__main__': unittest.main()
