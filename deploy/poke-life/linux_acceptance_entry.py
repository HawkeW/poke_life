"""Test-only adapter around an unchanged copy of upgrade.main, never production.

Only hardcoded external health/WS endpoints and the fixed backup unit name are
redirected to loopback/a unique fixture unit. Upgrade, backup validation, locking,
staging copying, identity/approval checks, audit and rollback remain real code.
"""
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import socket
import sys

sys.dont_write_bytecode = True  # Importing the unchanged module must not alter checked layout.
ENTRY_STAGE = 'guard'

def validate_config(config):
    root = config.get('root', '')
    match = re.fullmatch(r'/var/lib/poke-life-acceptance-([0-9a-f]{12})', root)
    if not match or type(config.get('port')) is not int or not 1024 <= config['port'] <= 65535:
        raise ValueError('invalid isolated fixture configuration')
    suffix = match.group(1)
    expected = {'name': 'poke-accept-' + suffix, 'user': 'plu' + suffix,
                'group': 'plg' + suffix, 'backup_name': 'poke-accept-backup-' + suffix}
    if any(config.get(key) != value for key, value in expected.items()):
        raise ValueError('fixture identity mismatch')
    return config


def loopback_websocket(token, port):
    if not re.fullmatch('[a-f0-9]{64}', token):
        raise ValueError('invalid synthetic acceptance credential')
    key = base64.b64encode(os.urandom(16)).decode()
    # This adapter intentionally uses plaintext loopback only: it is not TLS coverage.
    with socket.create_connection(('127.0.0.1', port), timeout=10) as conn:
        conn.sendall(('GET /v1/updates HTTP/1.1\r\nHost: 127.0.0.1\r\n'
                      'Upgrade: websocket\r\nConnection: Upgrade\r\n'
                      f'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n'
                      f'Authorization: Bearer {token}\r\n\r\n').encode())
        stream = conn.makefile('rb')
        status = stream.readline(4096)
        headers = {}
        for _ in range(64):
            line = stream.readline(4096)
            if line == b'\r\n':
                break
            name, value = line.decode().split(':', 1)
            headers[name.lower()] = value.strip()
        expected = base64.b64encode(hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
        if status.split()[1:2] != [b'101'] or headers.get('sec-websocket-accept') != expected:
            raise ValueError('fixture WebSocket authorization failed')
        if stream.read(2) != b'\x81\x05' or stream.read(5) != b'ready':
            raise ValueError('fixture WebSocket ready failed')


def configure(module, config):
    validate_config(config)
    root = Path(config['root'])
    module.STAGING = root / 'install' / 'staging'
    module.STATE, module.CONFIG = root / 'state', root / 'config'
    module.BACKUPS, module.DATA = root / 'backups', root / 'data'
    module.UNIT = Path('/etc/systemd/system') / (config['name'] + '.service')
    module.NAME = config['name']
    module.DEPLOY_USER, module.DEPLOY_GROUP = config['user'], config['group']
    module.BIND = f"127.0.0.1:{config['port']}:3840"
    real_run, real_health = module.run, module.health

    def isolated_run(*args):
        if args[0] == 'systemctl':
            args = tuple(config['backup_name'] + '.service' if item == 'poke-life-backup.service' else item for item in args)
        return real_run(*args)

    def isolated_health(url):
        if url not in ('http://127.0.0.1:3840/health', 'https://notes.oncew.com/poke-life/health'):
            raise ValueError('unexpected health target; no external request permitted')
        return real_health(f"http://127.0.0.1:{config['port']}/health")

    module.run = isolated_run
    module.health = isolated_health
    module.websocket = lambda token: loopback_websocket(token, config['port'])
    return module


def main():
    global ENTRY_STAGE
    if (sys.platform != 'linux' or os.geteuid() != 0 or len(sys.argv) != 5
            or os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted'):
        raise ValueError('isolated root fixture entry only')
    ENTRY_STAGE = 'configuration'
    path = Path(sys.argv[1])
    info = path.lstat()
    if info.st_uid != 0 or info.st_mode & 0o077 or not path.is_file() or path.is_symlink():
        raise ValueError('unsafe fixture configuration')
    config = validate_config(json.loads(path.read_text()))
    if path != Path(config['root']) / 'entry-config.json':
        raise ValueError('unexpected fixture configuration path')
    source = Path(config['root']) / 'install' / 'upgrade.py'
    ENTRY_STAGE = 'load-unchanged-upgrade'
    spec = importlib.util.spec_from_file_location('unchanged_upgrade', source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    configure(module, config)
    sys.argv = [str(source), *sys.argv[2:]]
    ENTRY_STAGE = 'upgrade-main'
    module.main()


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Isolated upgrade entry failed: ' + json.dumps({'stage': ENTRY_STAGE,
              'type': type(error).__name__, 'errno': error.errno if isinstance(error, OSError) else None}), file=sys.stderr)
        sys.exit(1)
