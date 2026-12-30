"""Fixed root entry: accepts only SHA, archive hash and image config digest."""
import base64
from contextlib import closing
import fcntl
import hashlib
import json
import os
import platform
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import ssl
import stat
import subprocess
import sys
import tempfile
import time
import urllib.request

STAGING = Path('/opt/poke-life/staging')
STATE = Path('/var/lib/poke-life-deploy')
UNIT = Path('/etc/systemd/system/poke-life-sync.service')
BACKUPS = Path('/var/backups/poke-life')
CONFIG = Path('/etc/poke-life-deploy')
NAME = 'poke-life-sync'


def run(*args):
    # Command output can include application data: never forward it to Actions.
    return subprocess.run(args, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True, timeout=180).stdout.strip()


def secure(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
        raise ValueError('unsafe root configuration')
    return path.read_text().strip()


def health(url):
    with urllib.request.urlopen(url, timeout=10) as response:
        if response.status != 200 or response.read(16) != b'ok':
            raise ValueError('health failed')


def websocket(token):
    # Actual protocol: authenticated GET /v1/updates, then text frame "ready".
    if not re.fullmatch(r'[a-f0-9]{64}', token):
        raise ValueError('invalid acceptance credential')
    key = base64.b64encode(os.urandom(16)).decode()
    with socket.create_connection(('notes.oncew.com', 443), timeout=10) as raw:
        with ssl.create_default_context().wrap_socket(raw, server_hostname='notes.oncew.com') as conn:
            conn.sendall(('GET /poke-life/v1/updates HTTP/1.1\r\n'
                          'Host: notes.oncew.com\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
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
                raise ValueError('WebSocket authorization failed')
            if stream.read(2) != b'\x81\x05' or stream.read(5) != b'ready':
                raise ValueError('WebSocket ready failed')


def verify(token):
    run('systemctl', 'is-active', NAME + '.service')
    if run('podman', 'inspect', NAME, '--format', '{{.State.Running}}') != 'true':
        raise ValueError('container not running')
    for url in ['http://127.0.0.1:3840/health', 'https://notes.oncew.com/poke-life/health']:
        health(url)
    websocket(token)


def wait_verify(token):
    for attempt in range(15):
        try:
            verify(token)
            return
        except Exception:
            if attempt == 14:
                raise
            time.sleep(2)


def recreate(image):
    run('systemctl', 'stop', NAME + '.service')
    run('podman', 'rm', '-f', '--ignore', NAME)
    run('podman', 'create', '--name', NAME, '--pull=never', '--user', '10001:10001',
        '--memory=192m', '--cpus=1', '--pids-limit=128', '--read-only', '--cap-drop=all',
        '--security-opt=no-new-privileges', '--log-opt=max-size=10mb',
        '-p', '127.0.0.1:3840:3840', '-v', '/var/lib/poke-life:/data:Z',
        '-e', 'LIFE_LISTEN=0.0.0.0:3840', '-e', 'LIFE_DB=/data/sync.sqlite3', image)
    # A recreated container has a different PIDFile. Always regenerate, including rollback.
    unit = run('podman', 'generate', 'systemd', '--name', NAME, '--time', '30')
    if '[Service]' not in unit or 'PIDFile=' not in unit:
        raise ValueError('invalid generated unit')
    temporary = UNIT.with_suffix('.service.new')
    temporary.write_text(unit + '\n')
    temporary.chmod(0o644)
    os.replace(temporary, UNIT)
    run('systemctl', 'daemon-reload')
    run('systemctl', 'start', NAME + '.service')


def backup():
    before = set(BACKUPS.glob('*.sqlite3'))
    run('systemctl', 'start', 'poke-life-backup.service')
    if run('systemctl', 'show', 'poke-life-backup.service', '-p', 'Result', '--value') != 'success':
        raise ValueError('backup service failed')
    fresh = set(BACKUPS.glob('*.sqlite3')) - before
    if len(fresh) != 1:
        raise ValueError('no unique new backup')
    path = fresh.pop()
    if path.is_symlink() or path.stat().st_size == 0:
        raise ValueError('invalid backup')
    with closing(sqlite3.connect(f'file:{path}?mode=ro', uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise ValueError('backup integrity failed')
        for table in ['accounts', 'devices']:
            db.execute(f'SELECT count(*) FROM {table}').fetchone()
    return str(path)


def upgrade(sha, checksum, digest):
    if not re.fullmatch('[0-9a-f]{40}', sha) or not re.fullmatch('[0-9a-f]{64}', checksum) or not re.fullmatch('sha256:[0-9a-f]{64}', digest):
        raise ValueError('invalid immutable identity')
    token = secure(CONFIG / 'acceptance-token')
    websocket(token)  # Missing/expired credentials block before changing anything.
    old = run('podman', 'inspect', NAME, '--format', '{{.Image}}')
    version = run('podman', 'inspect', NAME, '--format', '{{.Config.Image}}')
    # Exact old-image/new-SHA pair reviewed by an operator; never source executable config.
    approvals = json.loads(secure(CONFIG / 'compatibility.json'))
    if approvals.get(old + '/' + sha) != 'rollback-safe':
        raise ValueError('database compatibility not approved')
    audit = {'sha': sha, 'digest': digest, 'sha256': checksum, 'old_image': old,
             'old_version': version, 'result': 'preflight'}
    record = STATE / (str(time.time_ns()) + '.json')
    def save():
        record.write_text(json.dumps(audit) + '\n')
    save()
    # O_NOFOLLOW + private root copy closes upload replacement/symlink races.
    source = os.open(STAGING / (sha + '.tar'), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(source, 'rb') as incoming, tempfile.TemporaryDirectory(dir=STATE) as private:
        if not stat.S_ISREG(os.fstat(incoming.fileno()).st_mode):
            raise ValueError('archive must be a regular file')
        archive = Path(private) / 'image.tar'
        with archive.open('wb') as output:
            shutil.copyfileobj(incoming, output)
        with archive.open('rb') as content:
            actual = hashlib.file_digest(content, 'sha256').hexdigest()
        if actual != checksum:
            raise ValueError('archive checksum mismatch')
        run('podman', 'load', '-i', str(archive))
    image = 'localhost/poke-life-sync:' + sha
    identity = json.loads(run('podman', 'image', 'inspect', image))[0]
    if identity['Id'] != digest or identity['Architecture'] != 'amd64' or identity['Os'] != 'linux' or identity['Labels'].get('org.opencontainers.image.revision') != sha:
        raise ValueError('loaded image identity mismatch')
    # Retain old image by a root-owned rollback tag; never prune here.
    run('podman', 'tag', old, 'localhost/poke-life-rollback:' + str(time.time_ns()))
    audit['backup'] = backup()
    audit['old_unit'] = UNIT.read_text()
    save()
    try:
        recreate(digest)
        wait_verify(token)
        audit['result'] = 'success'
    except Exception:
        audit['result'] = 'rollback-started'
        save()
        try:
            recreate(old)
            wait_verify(token)
            audit['result'] = 'rolled-back'
        except Exception:
            audit['result'] = 'rollback-failed-manual-recovery-required'
            raise
        raise
    finally:
        save()


def main():
    os.umask(0o077)
    if sys.platform != 'linux' or platform.machine() not in ('x86_64', 'amd64') or os.geteuid() != 0 or len(sys.argv) != 4:
        raise ValueError('root entry requires three identity arguments')
    STATE.mkdir(mode=0o700, exist_ok=True)
    with (STATE / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            upgrade(*sys.argv[1:])
        except Exception:
            (STATE / (str(time.time_ns()) + '-failure.json')).write_text(json.dumps({
                'result': 'failed', 'sha': sys.argv[1] if re.fullmatch('[0-9a-f]{40}', sys.argv[1]) else 'invalid',
                'sha256': sys.argv[2] if re.fullmatch('[0-9a-f]{64}', sys.argv[2]) else 'invalid',
                'digest': sys.argv[3] if re.fullmatch('sha256:[0-9a-f]{64}', sys.argv[3]) else 'invalid'
            }) + '\n')
            raise


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Upgrade failed; inspect root-only deployment audit and service state.', file=sys.stderr)
        sys.exit(1)
