"""Resolve the actual config bytes referenced by a single-image Docker save archive."""
import hashlib
import json
import re
import sys
import tarfile


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def config_id(path):
    with tarfile.open(path, 'r:') as archive:
        entries = archive.getmembers()
        names = [entry.name for entry in entries]
        if len(names) != len(set(names)):
            raise ValueError('duplicate archive entry')
        manifest_entry = archive.getmember('manifest.json')
        if not manifest_entry.isfile() or manifest_entry.size > 1048576:
            raise ValueError('invalid archive manifest')
        manifest = json.load(archive.extractfile(manifest_entry), object_pairs_hook=unique_object)
        if not isinstance(manifest, list) or len(manifest) != 1:
            raise ValueError('exactly one image required')
        name = manifest[0]['Config']
        match = re.fullmatch(r'(?:blobs/sha256/([a-f0-9]{64})|([a-f0-9]{64})\.json)', name)
        if not match:
            raise ValueError('invalid config reference')
        entry = archive.getmember(name)
        if not entry.isfile() or entry.size > 1048576:
            raise ValueError('invalid config entry')
        raw = archive.extractfile(entry).read()
        digest = hashlib.sha256(raw).hexdigest()
        if digest != (match[1] or match[2]):
            raise ValueError('config reference hash mismatch')
        config = json.loads(raw, object_pairs_hook=unique_object)
        if config.get('os') != 'linux' or config.get('architecture') != 'amd64':
            raise ValueError('linux amd64 required')
        return digest


if __name__ == '__main__':
    print(config_id(sys.argv[1]))
