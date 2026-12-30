"""Disposable GitHub-hosted Linux acceptance; no production paths/hosts/credentials.

This creates temporary accounts, images and a uniquely named systemd unit on that
runner only. Never run it on a server holding real data.
"""
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import pwd
import grp
import shutil
import socket
import subprocess
import sys
import time
import uuid

sys.dont_write_bytecode = True


def run(*args, check=True):
    return subprocess.run(args, check=check, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, timeout=300)


def denied(user, *args):
    assert run('runuser', '-u', user, '--', *args, check=False).returncode != 0


def main():
    if (sys.argv[1:] != ['--isolated-runner'] or sys.platform != 'linux' or os.geteuid() != 0
            or os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted'):
        raise SystemExit('Requires explicit disposable GitHub-hosted Linux runner; never production')
    spec = importlib.util.spec_from_file_location('upgrade', Path(__file__).with_name('upgrade.py'))
    u = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(u)
    suffix = uuid.uuid4().hex[:12]
    name = 'poke-accept-' + suffix
    user, group = 'plu' + suffix, 'plg' + suffix
    root = Path('/opt') / ('poke-life-acceptance-' + suffix)
    root.mkdir(mode=0o700)
    root.chmod(0o711)  # Test sandbox ancestor: traverse only; install itself starts 0700.
    unit = Path('/etc/systemd/system') / (name + '.service')
    tags = []
    podman_ids = []
    try:
        run('groupadd', group)
        run('useradd', '--no-create-home', '--user-group', '--shell', '/usr/sbin/nologin', user)
        run('usermod', '-a', '-G', group, user)
        uid, gid = pwd.getpwnam(user).pw_uid, grp.getgrnam(group).gr_gid
        u.DEPLOY_USER, u.DEPLOY_GROUP = user, group
        assert u.layout_accounts() == (uid, gid)
        install = root / 'install'
        install.mkdir(mode=0o700)
        (install / 'staging').mkdir(mode=0o700)
        secret = install / 'legacy-secret'
        secret.write_text('isolated-fixture-only')
        secret.chmod(0o644)  # Legacy files may be readable if a parent is simply opened.
        run('setfacl', '-m', f'u:{user}:r--', str(secret))
        denied(user, 'test', '-x', str(install))  # Red: original root 0700 layout blocks upload.
        try:
            u.check_layout(install, (uid, gid))
            raise AssertionError('unprepared layout accepted')
        except ValueError:
            pass
        u.prepare_layout(install, (uid, gid))
        u.check_layout(install, (uid, gid))
        run('runuser', '-u', user, '--', 'test', '-x', str(install))
        denied(user, 'test', '-r', str(install))
        denied(user, 'test', '-w', str(install))
        denied(user, 'cat', str(secret))  # Also proves old named ACL no longer exposes the file.
        run('runuser', '-u', user, '--', 'touch', str(install / 'staging' / 'uploaded.tar'))
        denied(user, 'touch', str(install / 'modified-entry'))
        print('PASS real POSIX traversal/upload and legacy-file isolation')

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
            probe = run(sys.executable, '-c', 'import fcntl,sys; f=open(sys.argv[1],"w"); fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)', str(root / 'lock'), check=False)
            assert probe.returncode != 0
        print('PASS real flock and O_NOFOLLOW')

        context = root / 'build'
        context.mkdir()
        (context / 'server.py').write_text('from http.server import BaseHTTPRequestHandler,HTTPServer\nclass H(BaseHTTPRequestHandler):\n def do_GET(self):\n  self.send_response(200); self.end_headers(); self.wfile.write(b"ok")\n def log_message(self,*args): pass\nHTTPServer(("0.0.0.0",3840),H).serve_forever()\n')
        # Tiny test service, not a production image or a cross-version migration proof.
        (context / 'Dockerfile').write_text('FROM python:3.12-alpine\nCOPY server.py /server.py\nUSER 10001:10001\nENTRYPOINT ["python3","/server.py"]\n')
        sha = hashlib.sha1(suffix.encode()).hexdigest()
        for variant in ['old', 'new']:
            tag = 'localhost/' + name + ':' + variant
            tags.append(tag)
            run('docker', 'build', '--platform', 'linux/amd64', '--label', 'org.opencontainers.image.revision=' + sha,
                '--label', 'acceptance.variant=' + variant, '-t', tag, str(context))
            docker_id = u.config_id(run('docker', 'image', 'inspect', '--format', '{{.Id}}', tag).stdout.strip())
            archive = root / (variant + '.tar')
            run('docker', 'save', '-o', str(archive), tag)
            run('podman', 'load', '-i', str(archive))
            identity = json.loads(run('podman', 'image', 'inspect', tag).stdout)[0]
            assert u.config_id(identity['Id']) == docker_id
            assert identity['Architecture'] == 'amd64' and identity['Os'] == 'linux'
            assert identity['Labels']['org.opencontainers.image.revision'] == sha
            podman_ids.append(docker_id)
        assert podman_ids[0] != podman_ids[1]
        print('PASS real Docker-save / Podman-load config IDs (manifest Digest unused)')

        with socket.socket() as address:
            address.bind(('127.0.0.1', 0))
            port = address.getsockname()[1]
        data = root / 'data'
        data.mkdir()
        os.chown(data, 10001, 10001)
        marker = data / 'preserved-fixture'
        marker.write_text('preserve')
        u.NAME, u.UNIT, u.DATA, u.BIND = name, unit, data, f'127.0.0.1:{port}:3840'
        # Seed a test unit so the production recreate stop path starts from an existing service.
        run('podman', 'create', '--name', name, '-p', u.BIND, podman_ids[0])
        unit.write_text(run('podman', 'generate', 'systemd', '--name', name, '--time', '30').stdout)
        run('systemctl', 'daemon-reload')
        run('systemctl', 'start', name + '.service')
        pidfiles = []
        for image in [podman_ids[1], podman_ids[0]]:
            u.recreate(image)  # Real production create flags and atomic unit path.
            run('systemctl', 'is-active', name + '.service')
            for attempt in range(30):
                try:
                    u.health(f'http://127.0.0.1:{port}/health')
                    break
                except Exception:
                    if attempt == 29:
                        raise
                    time.sleep(1)
            container = json.loads(run('podman', 'inspect', name).stdout)[0]
            assert u.config_id(container['Image']) == image and container['State']['Running']
            pidfile = container['ConmonPidFile']
            assert 'PIDFile=' + pidfile in unit.read_text()
            pidfiles.append(pidfile)
            assert marker.read_text() == 'preserve'
        assert pidfiles[0] != pidfiles[1]
        print('PASS real Podman/systemd rebuild and old-image recovery with regenerated PIDFile; data fixture preserved')
    finally:
        run('systemctl', 'stop', name + '.service', check=False)
        run('podman', 'rm', '-f', '--ignore', name, check=False)
        unit.unlink(missing_ok=True)
        run('systemctl', 'daemon-reload', check=False)
        for image in podman_ids:
            run('podman', 'rmi', '-f', image, check=False)
        for tag in tags:
            run('docker', 'rmi', '-f', tag, check=False)
        run('userdel', user, check=False)
        run('groupdel', user, check=False)
        run('groupdel', group, check=False)
        # root was created by this process under this exact random prefix only.
        assert root.parent == Path('/opt') and root.name == 'poke-life-acceptance-' + suffix
        shutil.rmtree(root)


if __name__ == '__main__':
    main()
