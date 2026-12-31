"""Disposable hosted Linux only: real initialize/reinitialize, sshd and preflight.
All keys/data/services are new fixtures. No production credentials or endpoints.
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

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def run(*args, check=True):
    return subprocess.run(args, check=check, capture_output=True, text=True, timeout=300)

def port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]

def snapshot(paths):
    return {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for folder in paths for path in folder.rglob('*') if path.is_file()}

def fixture_config(suffix, http_port):
    return dict(root='/var/lib/poke-life-acceptance-' + suffix, name='poke-accept-' + suffix,
                user='plu' + suffix, group='plg' + suffix, port=http_port,
                backup_name='poke-accept-backup-' + suffix)

def main():
    if sys.argv[1:] != ['--isolated-runner'] or sys.platform != 'linux' or os.geteuid() != 0 or os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted':
        raise SystemExit('Disposable GitHub-hosted Linux runner required')
    suffix = uuid.uuid4().hex[:12]
    root = Path('/var/lib') / ('poke-life-acceptance-' + suffix)
    root.mkdir(mode=0o711); root.chmod(0o711)
    name, user, group = 'poke-accept-' + suffix, 'plu' + suffix, 'plg' + suffix
    policy = Path('/etc/sudoers.d') / name
    service = Path('/etc/systemd/system') / (name + '.service')
    timer = service.with_name(name + '.timer')
    timer_service = service.with_name(name + '-timer.service')
    tag = 'localhost/' + name + ':fixture'
    daemon = None
    source = root / 'source'; source.mkdir(mode=0o700)
    base = Path(__file__).parent
    try:
        for filename in ['initialize-upgrade.py', 'upgrade.py', 'upgrade.sh', 'prepare-upgrade.py', 'preflight.py', 'preflight.sh', 'linux_acceptance_entry.py']:
            shutil.copyfile(base / filename, source / filename)
            (source / filename).chmod(0o700 if filename.endswith('.sh') else 0o600)
        run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(root / 'client'))
        run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(root / 'host'))
        fingerprint_probe = root / 'fingerprint-probe.mjs'
        fingerprint_probe.write_text('import { verifyDeploymentKey } from ' + json.dumps((base.parent.parent / 'scripts/server-upgrade.mjs').resolve().as_uri()) + ';\nlet rejected=false;\ntry { verifyDeploymentKey(' + json.dumps(str(root / 'client')) + '); } catch(error) { if(error.message!=="Dedicated deployment key fingerprint mismatch") throw error; rejected=true; }\nif(!rejected) throw Error("Wrong fixture key unexpectedly accepted");\nconsole.log("PASS real ssh-keygen export rejected wrong fixture key before any network command");\n')
        run('node', str(fingerprint_probe))
        print('PASS real dedicated fingerprint gate rejects fresh wrong key before SSH')
        http_port, ssh_port = port(), port()
        while ssh_port == http_port: ssh_port = port()
        config = fixture_config(suffix, http_port)
        load('validate_fixture', base / 'linux_acceptance_entry.py').validate_config(config)
        # Only sandbox constants/external paths differ; production source stays unchanged.
        with (source / 'upgrade.py').open('a') as output:
            output.write('\nimport importlib.util as _iu\nimport types as _types\n_s=_iu.spec_from_file_location("adapter",' + repr(str(source / 'linux_acceptance_entry.py')) + ')\n_a=_iu.module_from_spec(_s); _s.loader.exec_module(_a)\n_m=_types.SimpleNamespace(**globals()); _a.configure(_m,' + repr(config) + ')\nglobals().update(vars(_m))\n_secure=secure\ndef secure(path):\n p=str(path)\n return _secure(Path(' + repr(str(root / 'install')) + ')/Path(p).name if p.startswith("/opt/poke-life/") else path)\n_run=run\ndef run(*args):\n return _run(*((' + repr(name + '.timer') + ' if item=="poke-life-backup.timer" else item) for item in args))\n')
        with (source / 'upgrade.py').open('a') as output:
            output.write('\n_checked_run=run\ndef run(*args):\n return _checked_run(*((' + repr(str(policy)) + ' if item=="/etc/sudoers.d/poke-life-upgrade" else item) for item in args))\n')
        (source / 'preflight.sh').write_text('#!/bin/sh\nexec /usr/bin/python3 -I -B ' + str(root / 'install' / 'preflight.py') + ' "$@"\n')
        installer = load('installer', source / 'initialize-upgrade.py')
        # Hosted fixture uses its trusted >=3.11 interpreter; production wrappers
        # retain the explicit /usr/bin/python3.11 path, tested separately on Linux.
        installer.verify_python = lambda: run(sys.executable, '-I', '-B', '-c', 'import sys; assert sys.version_info >= (3, 11)')
        installer.USER, installer.GROUP = user, group
        installer.HOME, installer.PARENT = root / 'account', root / 'install'
        installer.SUDOERS = policy
        installer.POLICY = installer.POLICY.replace('poke-deploy', user).replace('/opt/poke-life', str(installer.PARENT))
        def initialize(apply):
            sys.argv = ['initialize', '--public-key', str(root / 'client.pub')] + (['--apply'] if apply else [])
            installer.main()
        initialize(False)
        initialize(True)
        installed = snapshot([installer.PARENT, installer.HOME])
        initialize(True)
        assert snapshot([installer.PARENT, installer.HOME]) == installed
        (source / 'preflight.sh').write_text('conflicting fixture')
        try:
            initialize(True)
            raise AssertionError('conflicting source accepted')
        except ValueError:
            pass
        assert snapshot([installer.PARENT, installer.HOME]) == installed
        print('PASS real plan/apply/reapply and conflicting source refusal')

        for folder in ['data', 'backups', 'config', 'state']:
            (root / folder).mkdir(mode=0o700)
        token = os.urandom(32).hex()
        database = root / 'data' / 'sync.sqlite3'
        with closing(sqlite3.connect(database)) as db:
            db.executescript('CREATE TABLE accounts(id); CREATE TABLE devices(id,owner,digest); INSERT INTO accounts VALUES(1);')
            db.execute('INSERT INTO devices VALUES(?,?,?)', (1, 1, hashlib.sha256(token.encode()).digest())); db.commit()
            with closing(sqlite3.connect(root / 'backups' / 'existing.sqlite3')) as target: db.backup(target)
        os.chown(root / 'data', 10001, 10001); os.chown(database, 10001, 10001)
        (root / 'config' / 'acceptance-token').write_text(token); (root / 'config' / 'acceptance-token').chmod(0o600)
        (root / 'config' / 'compatibility.json').write_text('{}'); (root / 'config' / 'compatibility.json').chmod(0o600)
        fixture = load('existing_fixture', base / 'linux_acceptance.py')
        build = root / 'build'; build.mkdir()
        (build / 'server.py').write_text(fixture.SERVER)
        # initialize.main deliberately sets umask 077. This public fixture source
        # must remain readable by the container's non-root UID after Docker COPY.
        (build / 'server.py').chmod(0o644)
        (build / 'Dockerfile').write_text('FROM python:3.12-alpine\nENV ACCEPTANCE_VERSION=old\nCOPY server.py /server.py\nENTRYPOINT ["python3","/server.py"]\n')
        run('docker', 'build', '-t', tag, str(build))
        run('docker', 'save', '-o', str(root / 'fixture.tar'), tag)
        run('podman', 'load', '-i', str(root / 'fixture.tar'))
        run('podman', 'create', '--name', name, '--user', '10001:10001', '--read-only', '--cap-drop=all', '--security-opt=no-new-privileges', '-p', f'127.0.0.1:{http_port}:3840', '-v', str(root / 'data') + ':/data:Z', '-e', 'LIFE_DB=/data/sync.sqlite3', tag)
        service.write_text(run('podman', 'generate', 'systemd', '--name', name).stdout)
        timer_service.write_text('[Service]\nType=oneshot\nExecStart=/usr/bin/false\n')
        timer.write_text('[Timer]\nOnActiveSec=1h\nUnit=' + timer_service.name + '\n')
        run('systemctl', 'daemon-reload'); run('systemctl', 'start', service.name, timer.name)
        Path('/run/sshd').mkdir(mode=0o755, exist_ok=True)
        ssh_config = root / 'sshd_config'
        ssh_config.write_text(f'Port {ssh_port}\nListenAddress 127.0.0.1\nHostKey {root / "host"}\nPidFile {root / "sshd.pid"}\nAuthorizedKeysFile {installer.HOME / ".ssh/authorized_keys"}\nStrictModes yes\nUsePAM yes\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\nAllowUsers {user}\nLogLevel QUIET\n')
        run('/usr/sbin/sshd', '-t', '-f', str(ssh_config))
        daemon = subprocess.Popen(['/usr/sbin/sshd', '-D', '-f', str(ssh_config)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        hosts = root / 'known_hosts'
        hosts.write_text(f'[127.0.0.1]:{ssh_port} ' + (root / 'host.pub').read_text())
        ssh = ['ssh', '-i', str(root / 'client'), '-p', str(ssh_port), '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(hosts), '-o', 'GlobalKnownHostsFile=/dev/null', user + '@127.0.0.1']
        before = snapshot([root / 'data', root / 'backups', root / 'config', installer.PARENT / 'staging'])
        command = 'sudo -n ' + str(installer.PARENT / 'preflight.sh')
        diagnostic = run(sys.executable, '-I', '-B', '-c', 'import runpy,sys; p=sys.argv[1]; scope=runpy.run_path(p,run_name="fixture"); sys.argv=[p]; scope["main"]()', str(installer.PARENT / 'preflight.py'), check=False)
        if diagnostic.returncode:
            # Fixture-only exception summary; never dump locals, keys or HTTP headers.
            print('Fixture direct preflight: ' + diagnostic.stderr.strip().splitlines()[-1], flush=True)
        for attempt in range(20):
            result = run(*ssh, command, check=False)
            if result.returncode == 0: break
            if attempt == 19:
                login = run(*ssh, 'true', check=False)
                print('Fixture login exit=' + str(login.returncode) + ', preflight exit=' + str(result.returncode), flush=True)
                raise AssertionError('loopback read-only preflight failed')
            time.sleep(1)
        assert snapshot([root / 'data', root / 'backups', root / 'config', installer.PARENT / 'staging']) == before
        assert run(*ssh, 'sudo -n /usr/bin/true', check=False).returncode != 0
        backup = root / 'backups' / 'existing.sqlite3'
        backup.rename(backup.with_suffix('.held'))
        failed_before = snapshot([root / 'data', root / 'backups', root / 'config', installer.PARENT / 'staging'])
        assert run(*ssh, command, check=False).returncode != 0
        assert snapshot([root / 'data', root / 'backups', root / 'config', installer.PARENT / 'staging']) == failed_before
        print('PASS real loopback sshd, restricted sudo, read-only success and missing-backup failure with unchanged data')
    finally:
        if daemon: daemon.terminate(); daemon.wait(timeout=15)
        policy.unlink(missing_ok=True)
        run('systemctl', 'stop', service.name, timer.name, timer_service.name, check=False)
        run('podman', 'rm', '-f', '--ignore', name, check=False)
        for path in [service, timer, timer_service]: path.unlink(missing_ok=True)
        run('systemctl', 'daemon-reload', check=False)
        run('podman', 'rmi', '-f', tag, check=False); run('docker', 'rmi', '-f', tag, check=False)
        run('userdel', user, check=False); run('groupdel', user, check=False); run('groupdel', group, check=False)
        assert root.parent == Path('/var/lib') and root.name == 'poke-life-acceptance-' + suffix
        shutil.rmtree(root)

if __name__ == '__main__': main()
