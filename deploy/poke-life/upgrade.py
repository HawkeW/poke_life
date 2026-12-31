"""Fixed root entry: accepts only SHA, archive hash and image config ID."""
import base64
from contextlib import closing
import fcntl
import hashlib
import json
import os
import platform
from pathlib import Path
import re
import select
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
DATA = Path('/var/lib/poke-life')
BIND = '127.0.0.1:3840:3840'
NAME = 'poke-life-sync'
DEPLOY_USER = 'poke-deploy'
DEPLOY_GROUP = 'poke-life-deploy'


def config_id(value):
    """Canonical config ID is bare lowercase SHA256, never inspect.Digest/RepoDigest."""
    if not isinstance(value, str) or not re.fullmatch(r'(?:sha256:)?[0-9a-f]{64}', value):
        raise ValueError('invalid image config ID')
    return value.removeprefix('sha256:')


def error_code(error):
    return {'type': type(error).__name__[:64], 'errno': error.errno if isinstance(error, OSError) else None}


def journal_event(event):
    # AUTHPRIV is restricted to root/admin journal readers. No messages, paths, tokens,
    # command output, unit text or exception repr are sent to this fallback.
    try:
        import syslog
        syslog.openlog('poke-life-upgrade', facility=syslog.LOG_AUTHPRIV)
        syslog.syslog(syslog.LOG_ERR, json.dumps(event))
    except Exception:
        try:
            print('Deployment audit unavailable; inspect service state as root.', file=sys.stderr)
        except Exception:
            pass


def persist_audit(record, data):
    temporary = record.with_suffix('.partial')
    with temporary.open('w') as output:
        output.write(json.dumps(data) + '\n')
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, record)
    if sys.platform == 'linux':
        directory = os.open(record.parent, os.O_RDONLY)
        try:
            # Required checkpoint includes durable directory entry before stopping service.
            os.fsync(directory)
        finally:
            os.close(directory)


def safe_audit(record, data):
    try:
        persist_audit(record, data)
    except Exception as error:
        try:
            journal_event({'sha': data['sha'], 'stage': data['stage'], 'failed_stage': data.get('failed_stage'),
                           'result': data['result'], 'error': data.get('error'),
                           'rollback_error': data.get('rollback_error'), 'audit_error': error_code(error)})
        except Exception:
            pass  # Recovery must not depend on any diagnostics sink.


def layout_accounts():
    import grp
    import pwd
    user = pwd.getpwnam(DEPLOY_USER)
    group = grp.getgrnam(DEPLOY_GROUP)
    if user.pw_uid == 0 or user.pw_name not in group.gr_mem or set(group.gr_mem) != {user.pw_name}:
        raise ValueError('dedicated traversal group required')
    if any(account.pw_gid == group.gr_gid and account.pw_uid != user.pw_uid for account in pwd.getpwall()):
        raise ValueError('traversal group has other primary members')
    return user.pw_uid, group.gr_gid


def check_layout(parent=None, identities=None):
    parent = parent or STAGING.parent
    uid, gid = identities or layout_accounts()
    info = parent.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_gid != gid or stat.S_IMODE(info.st_mode) != 0o710:
        raise ValueError('root parent must grant only dedicated group traversal')
    for ancestor in parent.parents:
        entry = ancestor.lstat()
        if not stat.S_ISDIR(entry.st_mode) or entry.st_uid != 0 or entry.st_mode & 0o022:
            raise ValueError('unsafe parent ancestor')
    for child in parent.iterdir():
        entry = child.lstat()
        if child.name == 'staging':
            if not stat.S_ISDIR(entry.st_mode) or entry.st_uid != uid or stat.S_IMODE(entry.st_mode) != 0o700:
                raise ValueError('unsafe deployment staging')
        elif entry.st_uid != 0 or entry.st_mode & 0o077 or not (stat.S_ISREG(entry.st_mode) or stat.S_ISDIR(entry.st_mode)):
            raise ValueError('legacy entry must remain root-only')
    if not (parent / 'staging').is_dir():
        raise ValueError('missing staging')


def prepare_layout(parent=None, identities=None):
    """One-time administrator operation, never granted to the deployment account."""
    parent = parent or STAGING.parent
    uid, gid = identities or layout_accounts()
    entries = [parent, *parent.iterdir()]
    if parent.lstat().st_mode & 0o022:
        raise ValueError('installation parent is writable by untrusted users')
    # Prevalidate entire plan before mutations; no symlinks/devices or unexpected owners.
    for entry in entries:
        info = entry.lstat()
        allowed_owner = (0, uid) if entry.name == 'staging' and entry != parent else (0,)
        if info.st_uid not in allowed_owner or not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
            raise ValueError('unsafe existing installation entry')
    for ancestor in parent.parents:
        info = ancestor.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            raise ValueError('unsafe installation ancestor')
    staging = parent / 'staging'
    if staging.exists() and (not staging.is_dir() or any(staging.iterdir())):
        raise ValueError('archive old staging contents as root before preparation')
    parent.chmod(0o700)  # From here until final grant, preparation failures stay root-only.
    # Remove inherited/named ACLs before widening the parent mask to execute-only.
    for entry in entries:
        run('setfacl', '-b', '--', str(entry))
        if entry.is_dir():
            run('setfacl', '-k', '--', str(entry))
        entry.chmod(stat.S_IMODE(entry.stat().st_mode) & 0o700)
    if not staging.exists():
        staging.mkdir(mode=0o700)
    os.chown(staging, uid, gid)
    staging.chmod(0o700)
    os.chown(parent, 0, gid)
    parent.chmod(0o710)  # Last: traversal is granted after legacy contents are sealed.
    check_layout(parent, (uid, gid))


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
    image = config_id(image)
    run('systemctl', 'stop', NAME + '.service')
    run('podman', 'rm', '-f', '--ignore', NAME)
    run('podman', 'create', '--name', NAME, '--pull=never', '--user', '10001:10001',
        '--memory=192m', '--cpus=1', '--pids-limit=128', '--read-only', '--cap-drop=all',
        '--security-opt=no-new-privileges', '--log-opt=max-size=10mb',
        '-p', BIND, '-v', str(DATA) + ':/data:Z',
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


def upgrade(sha, checksum, image_config_id):
    if not re.fullmatch('[0-9a-f]{40}', sha) or not re.fullmatch('[0-9a-f]{64}', checksum):
        raise ValueError('invalid immutable identity')
    image_config_id = config_id(image_config_id)
    audit = {'sha': sha, 'config_id': image_config_id, 'sha256': checksum,
             'result': 'preflight', 'stage': 'credentials'}
    record = STATE / (str(time.time_ns()) + '.json')
    try:
        perform_upgrade(sha, checksum, image_config_id, audit, record)
    except Exception as error:
        if 'error' not in audit:
            audit['error'] = error_code(error)
            audit['result'] = 'preflight-failed'
        safe_audit(record, audit)
        raise


def perform_upgrade(sha, checksum, image_config_id, audit, record):
    token = secure(CONFIG / 'acceptance-token')
    websocket(token)  # Missing/expired credentials block before changing anything.
    audit['stage'] = 'old-image'
    old = config_id(run('podman', 'inspect', NAME, '--format', '{{.Image}}'))
    old_identity = json.loads(run('podman', 'image', 'inspect', old))[0]
    if config_id(old_identity['Id']) != old or old_identity['Architecture'] != 'amd64' or old_identity['Os'] != 'linux':
        raise ValueError('old image identity mismatch')
    version = run('podman', 'inspect', NAME, '--format', '{{.Config.Image}}')
    # Exact old-image/new-SHA pair reviewed by an operator; never source executable config.
    approvals = json.loads(secure(CONFIG / 'compatibility.json'))
    audit['stage'] = 'compatibility'
    if approvals.get(old + '/' + sha) != 'rollback-safe':
        raise ValueError('database compatibility not approved')
    audit.update(old_image=old, old_version=version, stage='archive')
    persist_audit(record, audit)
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
    audit['stage'] = 'new-image'
    identity = json.loads(run('podman', 'image', 'inspect', image))[0]
    if config_id(identity['Id']) != image_config_id or identity['Architecture'] != 'amd64' or identity['Os'] != 'linux' or identity['Labels'].get('org.opencontainers.image.revision') != sha:
        raise ValueError('loaded image identity mismatch')
    # Retain old image by a root-owned rollback tag; never prune here.
    run('podman', 'tag', old, 'localhost/poke-life-rollback:' + str(time.time_ns()))
    audit['stage'] = 'backup'
    audit['backup'] = backup()
    audit['old_unit'] = UNIT.read_text()
    audit['stage'] = 'switch-checkpoint'
    persist_audit(record, audit)  # Required information must be durable before stop/rm.
    try:
        audit['stage'] = 'recreate-new'
        recreate(image_config_id)
        audit['stage'] = 'verify-new'
        wait_verify(token)
        audit['result'] = 'success'
    except Exception as original:
        audit['failed_stage'] = audit['stage']
        audit['error'] = error_code(original)
        audit['result'] = 'rollback-started'
        audit['stage'] = 'recreate-old'
        safe_audit(record, audit)
        try:
            recreate(old)
            audit['stage'] = 'verify-old'
            wait_verify(token)
            audit['result'] = 'rolled-back'
        except Exception as recovery:
            audit['result'] = 'rollback-failed-manual-recovery-required'
            audit['rollback_error'] = error_code(recovery)
        # Bare raise preserves original failure, even if recovery or audit failed.
        raise
    finally:
        safe_audit(record, audit)


def read_identities(stream, timeout=10):
    deadline = time.monotonic() + timeout
    data = b''
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0 or not select.select([stream], [], [], remaining)[0]:
            raise ValueError('identity input deadline exceeded')
        chunk = os.read(stream.fileno(), 172 - len(data))
        if not chunk:
            break
        data += chunk
        if len(data) > 171:
            raise ValueError('identity input too long')
    if not re.fullmatch(rb'[a-f0-9]{40} [a-f0-9]{64} [a-f0-9]{64}\n', data):
        raise ValueError('invalid identity input')
    return data.decode('ascii').strip().split(' ')


def main():
    os.umask(0o077)
    if sys.platform != 'linux' or platform.machine() not in ('x86_64', 'amd64') or os.geteuid() != 0 or len(sys.argv) != 1:
        raise ValueError('fixed no-argument root entry required')
    identities = read_identities(sys.stdin.buffer)
    check_layout()
    STATE.mkdir(mode=0o700, exist_ok=True)
    with (STATE / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            upgrade(*identities)
        except Exception as error:
            try:
                journal_event({'stage': 'entry-failed', 'result': 'failed', 'error': error_code(error)})
            except Exception:
                pass
            raise


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Upgrade failed; inspect root-only deployment audit and service state.', file=sys.stderr)
        sys.exit(1)
