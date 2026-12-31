"""Full-entry acceptance on a disposable GitHub-hosted Linux runner only.

No production paths, services, credentials or network endpoints are used. The
unchanged upgrade.main runs through a narrowly scoped temporary sudo wrapper;
test-only adapters redirect fixed external edges to local fixtures.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import time
import uuid
from contextlib import closing

sys.dont_write_bytecode = True

SERVER = '''from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
import base64, hashlib, os, sqlite3

class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *args): pass
    def do_GET(self):
        with closing(sqlite3.connect('file:' + os.environ['LIFE_DB'] + '?mode=ro', uri=True)) as db:
            if self.path == '/v1/updates':
                token = self.headers.get('Authorization', '').removeprefix('Bearer ')
                authorized = db.execute('SELECT count(*) FROM devices WHERE digest=?', (hashlib.sha256(token.encode()).digest(),)).fetchone()[0] == 1
                if not authorized:
                    self.send_error(401); return
                key = self.headers.get('Sec-WebSocket-Key', '')
                accept = base64.b64encode(hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
                self.send_response(101)
                self.send_header('Upgrade', 'websocket')
                self.send_header('Connection', 'Upgrade')
                self.send_header('Sec-WebSocket-Accept', accept)
                self.end_headers()
                self.wfile.write(bytes([129, 5]) + b'ready'); self.close_connection = True; return
            assert db.execute('SELECT count(*) FROM accounts').fetchone()[0] == 1
            assert db.execute('SELECT count(*) FROM devices').fetchone()[0] == 1
            healthy = os.environ['ACCEPTANCE_VERSION'] != 'bad'
            body = b'ok' if healthy else b'failed'
            self.send_response(200 if healthy else 503)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Connection', 'close')
            self.end_headers(); self.wfile.write(body); self.close_connection = True

HTTPServer(('0.0.0.0', 3840), Handler).serve_forever()
'''

BACKUP = '''from contextlib import closing
from pathlib import Path
import os, sqlite3, sys, time
os.umask(0o077)
destination = Path(sys.argv[2]) / (str(time.time_ns()) + '.sqlite3')
with closing(sqlite3.connect('file:' + sys.argv[1] + '?mode=ro', uri=True)) as source:
    with closing(sqlite3.connect(destination)) as target:
        source.backup(target)
        assert target.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
'''


def run(*args, check=True, input=None):
    return subprocess.run(args, check=check, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, timeout=300, input=input)


def denied(user, *args):
    assert run('runuser', '-u', user, '--', *args, check=False).returncode != 0


def database_snapshot(path):
    with closing(sqlite3.connect('file:' + str(path) + '?mode=ro', uri=True)) as db:
        assert db.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
        return (db.execute('SELECT * FROM accounts ORDER BY id').fetchall(),
                db.execute('SELECT * FROM devices ORDER BY id').fetchall())


def assert_state(module, expected, port, version):
    run('systemctl', 'is-active', module.NAME + '.service')
    for attempt in range(30):
        try:
            module.health(f'http://127.0.0.1:{port}/health')
            break
        except Exception:
            if attempt == 29:
                raise
            time.sleep(1)
    container = json.loads(run('podman', 'inspect', module.NAME).stdout)[0]
    assert module.config_id(container['Image']) == expected and container['State']['Running']
    identity = json.loads(run('podman', 'image', 'inspect', expected).stdout)[0]
    assert module.config_id(identity['Id']) == expected
    assert identity['Architecture'] == 'amd64' and identity['Os'] == 'linux'
    assert identity['Labels']['acceptance.version'] == version
    host, config = container['HostConfig'], container['Config']
    assert host['Memory'] == 192 * 1024 * 1024 and host['PidsLimit'] == 128
    assert host['CpuPeriod'] > 0 and host['CpuQuota'] == host['CpuPeriod']  # --cpus=1
    assert host['ReadonlyRootfs'] and config['User'] == '10001:10001'
    assert any('no-new-privileges' in option for option in host['SecurityOpt'])
    assert 'LIFE_DB=/data/sync.sqlite3' in config['Env']
    assert 'LIFE_LISTEN=0.0.0.0:3840' in config['Env']
    ports = host['PortBindings']['3840/tcp']
    assert ports == [{'HostIp': '127.0.0.1', 'HostPort': str(port)}]
    assert any(mount['Source'] == str(module.DATA) and mount['Destination'] == '/data' for mount in container['Mounts'])
    status = dict(line.split(':', 1) for line in Path(f"/proc/{container['State']['Pid']}/status").read_text().splitlines() if ':' in line)
    assert int(status['CapEff'].strip(), 16) == 0 and int(status['CapBnd'].strip(), 16) == 0
    assert status['NoNewPrivs'].strip() == '1'
    assert status['Uid'].split() == ['10001'] * 4
    assert status['Gid'].split() == ['10001'] * 4
    pidfile = container['ConmonPidFile']
    assert 'PIDFile=' + pidfile in module.UNIT.read_text()
    conmon = int(Path(pidfile).read_text().strip())
    assert int(run('systemctl', 'show', module.NAME + '.service', '-p', 'MainPID', '--value').stdout) == conmon
    os.kill(conmon, 0)
    return container


def assert_audit(root, image, before, checksum, result, snapshot):
    records = [json.loads(path.read_text()) for path in (root / 'state').glob('*.json')]
    records = [record for record in records if record['sha'] == image['sha']]
    assert len(records) == 1
    audit = records[0]
    assert audit['result'] == result and audit['config_id'] == image['id'] and audit['sha256'] == checksum
    assert audit['old_image'] == before['Image'].removeprefix('sha256:')
    assert audit['old_version'] == before['Config']['Image']
    assert 'PIDFile=' + before['ConmonPidFile'] in audit['old_unit']
    backup = Path(audit['backup'])
    assert backup.parent == root / 'backups' and backup.is_file()
    assert database_snapshot(backup) == snapshot
    if result == 'rolled-back':
        assert audit['failed_stage'] == 'verify-new' and audit['stage'] == 'verify-old'
        assert audit['error']['type'] == 'HTTPError' and 'rollback_error' not in audit
    else:
        assert 'error' not in audit
    assert database_snapshot(root / 'data' / 'sync.sqlite3') == snapshot


def main():
    if (sys.argv[1:] != ['--isolated-runner'] or sys.platform != 'linux' or os.geteuid() != 0
            or os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted'):
        raise SystemExit('Requires explicit disposable GitHub-hosted Linux runner; never production')
    import fcntl
    import pwd
    import grp
    spec = importlib.util.spec_from_file_location('upgrade', Path(__file__).with_name('upgrade.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    spec = importlib.util.spec_from_file_location('isolated_entry', Path(__file__).with_name('linux_acceptance_entry.py'))
    entry = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(entry)
    suffix = uuid.uuid4().hex[:12]
    name, backup_name = 'poke-accept-' + suffix, 'poke-accept-backup-' + suffix
    user, group = 'plu' + suffix, 'plg' + suffix
    base = Path('/var/lib')
    for ancestor in [base, *base.parents]:
        info = ancestor.lstat()
        if not ancestor.is_dir() or ancestor.is_symlink() or info.st_uid != 0 or info.st_mode & 0o022:
            raise ValueError('unsafe isolated fixture ancestor: ' + str(ancestor))
    root = base / ('poke-life-acceptance-' + suffix)
    root.mkdir(mode=0o711)
    root.chmod(0o711)
    unit = Path('/etc/systemd/system') / (name + '.service')
    backup_unit = unit.with_name(backup_name + '.service')
    sudoers = Path('/etc/sudoers.d') / name
    images = []
    try:
        run('groupadd', group)
        run('useradd', '--no-create-home', '--user-group', '--shell', '/usr/sbin/nologin', user)
        run('usermod', '-a', '-G', group, user)
        uid, gid = pwd.getpwnam(user).pw_uid, grp.getgrnam(group).gr_gid
        module.DEPLOY_USER, module.DEPLOY_GROUP = user, group
        assert module.layout_accounts() == (uid, gid)
        install = root / 'install'
        install.mkdir(mode=0o700)
        (install / 'staging').mkdir(mode=0o700)
        for filename in ['upgrade.py', 'linux_acceptance_entry.py']:
            shutil.copyfile(Path(__file__).with_name(filename), install / filename)
            (install / filename).chmod(0o600)
            assert (install / filename).read_bytes() == Path(__file__).with_name(filename).read_bytes()
        wrapper = install / 'entry.sh'
        wrapper.write_text('#!/bin/sh\nset -eu\nPATH=/usr/sbin:/usr/bin:/sbin:/bin\nexport PATH\nunset PYTHONPATH PYTHONHOME\nexec /usr/bin/python3 -I -B ' + str(install / 'linux_acceptance_entry.py') + ' ' + str(root / 'entry-config.json') + ' "$@"\n')
        wrapper.chmod(0o700)
        secret = install / 'legacy-secret'
        secret.write_text('isolated-fixture-only')
        secret.chmod(0o644)
        run('setfacl', '-m', f'u:{user}:r--', str(secret))
        denied(user, 'test', '-x', str(install))
        try:
            module.check_layout(install, (uid, gid))
            raise AssertionError('unprepared layout accepted')
        except ValueError:
            pass
        module.prepare_layout(install, (uid, gid))
        module.check_layout(install, (uid, gid))
        run('runuser', '-u', user, '--', 'test', '-x', str(install))
        denied(user, 'test', '-r', str(install))
        denied(user, 'test', '-w', str(install))
        denied(user, 'cat', str(secret))
        denied(user, 'touch', str(install / 'modified-entry'))
        print('PASS POSIX traversal and legacy-file isolation')

        link = root / 'symlink'
        link.symlink_to(secret)
        try:
            descriptor = os.open(link, os.O_RDONLY | os.O_NOFOLLOW)
        except OSError:
            pass
        else:
            os.close(descriptor)
            raise AssertionError('O_NOFOLLOW accepted symlink')
        with (root / 'lock').open('w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            assert run(sys.executable, '-c', 'import fcntl,sys; f=open(sys.argv[1],"w"); fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)', str(root / 'lock'), check=False).returncode != 0
        print('PASS real flock and O_NOFOLLOW')

        with socket.socket() as address:
            address.bind(('127.0.0.1', 0))
            port = address.getsockname()[1]
        for folder in ['config', 'state', 'backups', 'data', 'build']:
            (root / folder).mkdir(mode=0o700)
        data = root / 'data'
        token = os.urandom(32).hex()
        database = data / 'sync.sqlite3'
        with closing(sqlite3.connect(database)) as db:
            db.executescript('CREATE TABLE accounts(id TEXT, name TEXT, credential_hash TEXT, admin INTEGER); CREATE TABLE devices(id TEXT, owner TEXT, digest BLOB);')
            db.execute('INSERT INTO accounts VALUES(?,?,?,?)', ('synthetic-account', 'isolated-user', 'fixture-hash', 0))
            db.execute('INSERT INTO devices VALUES(?,?,?)', ('synthetic-device', 'synthetic-account', hashlib.sha256(token.encode()).digest()))
            db.commit()
        os.chown(data, 10001, 10001)
        os.chown(database, 10001, 10001)
        database.chmod(0o600)
        snapshot = database_snapshot(database)
        credentials = root / 'config' / 'acceptance-token'
        credentials.write_text(token)
        credentials.chmod(0o600)
        config = dict(root=str(root), name=name, backup_name=backup_name, user=user, group=group, port=port)
        config_file = root / 'entry-config.json'
        config_file.write_text(json.dumps(config))
        config_file.chmod(0o600)
        approvals = root / 'config' / 'compatibility.json'
        approvals.write_text('{}')
        approvals.chmod(0o600)
        backup_script = root / 'backup-fixture.py'
        backup_script.write_text(BACKUP)
        backup_script.chmod(0o700)
        backup_unit.write_text('[Unit]\nDescription=Isolated SQLite backup fixture\n[Service]\nType=oneshot\nUMask=0077\nExecStart=/usr/bin/python3 ' + str(backup_script) + ' ' + str(database) + ' ' + str(root / 'backups') + '\n')
        backup_unit.chmod(0o644)
        policy = root / 'entry.sudoers'
        policy.write_text('Defaults:' + user + ' env_keep += "GITHUB_ACTIONS RUNNER_ENVIRONMENT"\n' + user + ' ALL=(root) NOPASSWD: ' + str(wrapper) + ' ""\n')
        policy.chmod(0o440)
        run('visudo', '-cf', str(policy))
        shutil.copyfile(policy, sudoers)
        sudoers.chmod(0o440)
        denied(user, 'sudo', '-n', '/usr/bin/true')
        denied(user, 'sudo', '-n', str(wrapper))

        context = root / 'build'
        (context / 'server.py').write_text(SERVER)
        (context / 'Dockerfile').write_text('FROM python:3.12-alpine\nARG VARIANT\nENV ACCEPTANCE_VERSION=$VARIANT\nCOPY server.py /server.py\nUSER 10001:10001\nENTRYPOINT ["python3","/server.py"]\n')
        for variant in ['old', 'new', 'bad']:
            sha = hashlib.sha256((suffix + variant).encode()).hexdigest()[:40]
            tag = 'localhost/poke-life-sync:' + sha  # Required by unchanged upgrade; random test SHA only.
            image = dict(sha=sha, tag=tag, version=variant, archive=root / (variant + '.tar'))
            images.append(image)
            run('docker', 'build', '--platform', 'linux/amd64', '--build-arg', 'VARIANT=' + variant,
                '--label', 'org.opencontainers.image.revision=' + sha, '--label', 'acceptance.version=' + variant, '-t', tag, str(context))
            run('docker', 'save', '-o', str(image['archive']), tag)
            verifier_spec = importlib.util.spec_from_file_location('archive_identity', Path(__file__).parents[2] / 'scripts' / 'server-image-config.py')
            verifier = importlib.util.module_from_spec(verifier_spec)
            verifier_spec.loader.exec_module(verifier)
            image['id'] = verifier.config_id(image['archive'])
            image['archive'].chmod(0o644)
        old, new, bad = images
        assert len({image['id'] for image in images}) == 3
        run('podman', 'load', '-i', str(old['archive']))
        module.NAME, module.UNIT, module.DATA, module.BIND = name, unit, data, f'127.0.0.1:{port}:3840'
        # Seed uses the same constraints; validate old health/identity/PIDFile before any upgrade.
        run('podman', 'create', '--name', name, '--pull=never', '--user', '10001:10001',
            '--memory=192m', '--cpus=1', '--pids-limit=128', '--read-only', '--cap-drop=all',
            '--security-opt=no-new-privileges', '-p', module.BIND, '-v', str(data) + ':/data:Z',
            '-e', 'LIFE_LISTEN=0.0.0.0:3840', '-e', 'LIFE_DB=/data/sync.sqlite3', old['id'])
        unit.write_text(run('podman', 'generate', 'systemd', '--name', name, '--time', '30').stdout)
        unit.chmod(0o644)
        run('systemctl', 'daemon-reload')
        run('systemctl', 'start', name + '.service')
        before = assert_state(module, old['id'], port, 'old')
        entry.loopback_websocket(token, port)
        try:
            entry.loopback_websocket('0' * 64, port)
            raise AssertionError('unauthorized synthetic token accepted')
        except ValueError:
            pass
        print('PASS initial old health/PIDFile, identity and resource constraints')

        for image, expected_result, expected_current in [(new, 'success', new), (bad, 'rolled-back', new)]:
            approvals.write_text(json.dumps({module.config_id(before['Image']) + '/' + image['sha']: 'rollback-safe'}))
            upload = install / 'staging' / (image['sha'] + '.tar')
            run('runuser', '-u', user, '--', 'cp', str(image['archive']), str(upload))
            assert upload.stat().st_uid == uid
            with image['archive'].open('rb') as content:
                checksum = hashlib.file_digest(content, 'sha256').hexdigest()
            prior_backups = set((root / 'backups').glob('*.sqlite3'))
            # Actual non-root -> restricted sudo -> fixed test wrapper -> unchanged main.
            outcome = run('runuser', '-u', user, '--', 'sudo', '-n', str(wrapper), check=False, input=image['sha'] + ' ' + checksum + ' ' + image['id'] + '\n')
            assert token not in outcome.stdout + outcome.stderr
            if outcome.returncode != (0 if expected_result == 'success' else 1):
                events = [json.loads(path.read_text()) for path in (root / 'state').glob('*.json')]
                events = [{key: event.get(key) for key in ['stage', 'result', 'error', 'rollback_error']} for event in events if event['sha'] == image['sha']]
                # Only our JSON diagnostic, never raw exception messages/command output.
                prefix = 'Isolated upgrade entry failed: '
                detail = outcome.stderr.strip()
                entry_error = json.loads(detail[len(prefix):]) if detail.startswith(prefix) else {'stage': 'sudo-or-wrapper', 'type': 'unknown'}
                print(json.dumps({'unexpected_exit': outcome.returncode, 'entry': entry_error, 'audit': events}), flush=True)
            assert outcome.returncode == (0 if expected_result == 'success' else 1)
            after = assert_state(module, expected_current['id'], port, expected_current['version'])
            assert after['ConmonPidFile'] != before['ConmonPidFile']
            assert len(set((root / 'backups').glob('*.sqlite3')) - prior_backups) == 1
            assert_audit(root, image, before, checksum, expected_result, snapshot)
            retained = json.loads(run('podman', 'image', 'inspect', module.config_id(before['Image'])).stdout)[0]
            assert any(tag.startswith('localhost/poke-life-rollback:') for tag in retained['RepoTags'])
            before = after
            print('PASS full main: ' + expected_result + ', backup/audit/version/SQLite accounts and authorization preserved')
    finally:
        sudoers.unlink(missing_ok=True)
        run('systemctl', 'stop', name + '.service', backup_name + '.service', check=False)
        run('podman', 'rm', '-f', '--ignore', name, check=False)
        unit.unlink(missing_ok=True)
        backup_unit.unlink(missing_ok=True)
        run('systemctl', 'daemon-reload', check=False)
        for image in images:
            if 'id' in image:
                run('podman', 'rmi', '-f', image['id'], check=False)
            run('docker', 'rmi', '-f', image['tag'], check=False)
        run('userdel', user, check=False)
        run('groupdel', user, check=False)
        run('groupdel', group, check=False)
        assert root.parent == base and root.name == 'poke-life-acceptance-' + suffix
        shutil.rmtree(root)


if __name__ == '__main__':
    main()
