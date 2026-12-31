"""Administrator-only conservative installer. Default is plan; --apply is explicit.

Use a reviewed root-owned source directory. Existing conflicting files, keys or
permissions are never overwritten. Does not start/stop services or touch data.
"""
import argparse
import base64
from datetime import date
import os
import re
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
USER, GROUP = 'poke-deploy', 'poke-life-deploy'
HOME = Path('/var/lib/poke-life-deploy-account')
PARENT = Path('/opt/poke-life')
SOURCE = Path(__file__).resolve().parent
SUDOERS = Path('/etc/sudoers.d/poke-life-upgrade')
POLICY = ('Defaults:poke-deploy env_reset\n'
          'poke-deploy ALL=(root) NOPASSWD: /opt/poke-life/upgrade.sh "", /opt/poke-life/preflight.sh ""\n')


def verify_python():
    interpreter = Path('/usr/bin/python3.11')
    for path in [interpreter, *interpreter.parents]:
        info = path.lstat()
        if info.st_uid != 0 or info.st_mode & 0o022 or path.is_symlink():
            raise ValueError('unsafe fixed Python interpreter')
    if not interpreter.is_file():
        raise ValueError('fixed Python interpreter required')
    subprocess.run([str(interpreter), '-I', '-B', '-c',
                    'import sys; assert sys.version_info[:2] == (3, 11)'],
                   check=True, capture_output=True, timeout=10)

def public_key(text):
    parts = text.strip().split()
    if len(parts) < 2 or parts[0] != 'ssh-ed25519' or '\n' in text.strip():
        raise ValueError('one explicit Ed25519 public key required')
    raw = base64.b64decode(parts[1], validate=True)
    if len(raw) != 51 or raw[:19] != b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20':
        raise ValueError('invalid Ed25519 public key')
    return 'restrict ' + parts[0] + ' ' + parts[1] + ' poke-life-server-production\n'

def run(*args):
    subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def require_locked_account(user):
    result = subprocess.run(['passwd', '-S', user], capture_output=True, text=True,
                            env={**os.environ, 'LC_ALL': 'C', 'LANG': 'C'})
    if result.returncode != 0 or result.stderr:
        raise ValueError('cannot verify locked account')
    pattern = (re.escape(user) + r' +(L|LK) +\d{4}-\d{2}-\d{2}'
               r' +-?\d+ +-?\d+ +-?\d+ +-?\d+(?: +(\(Password locked\.\)))?\n?')
    match = re.fullmatch(pattern, result.stdout)
    if not match or (match[2] and match[1] != 'LK'):
        raise ValueError('existing account must already have locked login')
    date.fromisoformat(result.stdout.split()[2])

def existing_file(path, content, mode):
    if path.exists() or path.is_symlink():
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != mode or path.read_bytes() != content:
            raise ValueError('existing file conflict: ' + str(path))

def main():
    import grp
    import pwd
    parser = argparse.ArgumentParser()
    parser.add_argument('--public-key', required=True, type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise ValueError('administrator required')
    verify_python()
    os.umask(0o077)
    key = public_key(args.public_key.read_text())
    source = SOURCE
    for target in [source, PARENT.parent, HOME.parent]:
        for ancestor in [target, *target.parents]:
            if ancestor.exists():
                info = ancestor.lstat()
                if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
                    raise ValueError('unsafe source or destination ancestor')
    files = {}
    for name in ['upgrade.py', 'upgrade.sh', 'prepare-upgrade.py', 'preflight.py', 'preflight.sh']:
        origin = source / name
        info = origin.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            raise ValueError('reviewed root-owned installer source required')
        files[PARENT / name] = (origin.read_bytes(), 0o700 if name.endswith('.sh') else 0o600)
    files[HOME / '.ssh' / 'authorized_keys'] = (key.encode(), 0o644)
    files[SUDOERS] = (POLICY.encode(), 0o440)
    for path, (content, mode) in files.items():
        existing_file(path, content, mode)
    try:
        user = pwd.getpwnam(USER)
    except KeyError:
        user = None
    if user is not None:
        if user.pw_uid == 0 or user.pw_dir != str(HOME) or user.pw_shell != '/bin/sh':
            raise ValueError('existing account conflict')
        primary = grp.getgrgid(user.pw_gid)
        if primary.gr_name != USER or set(primary.gr_mem) - {USER} or any(account.pw_gid == user.pw_gid and account.pw_uid != user.pw_uid for account in pwd.getpwall()):
            raise ValueError('existing primary group conflict')
        require_locked_account(USER)
        if any(group.gr_name not in (USER, GROUP) for group in grp.getgrall() if USER in group.gr_mem):
            raise ValueError('existing account has other group memberships')
    else:
        try:
            grp.getgrnam(USER)
        except KeyError:
            pass
        else:
            raise ValueError('orphan primary group conflict')
    try:
        group = grp.getgrnam(GROUP)
        if set(group.gr_mem) - {USER} or any(account.pw_gid == group.gr_gid for account in pwd.getpwall()):
            raise ValueError('existing traversal group conflict')
    except KeyError:
        group = None
    directories = [(HOME, 0o755), (HOME / '.ssh', 0o755)]
    for path, mode in directories:
        if path.exists() or path.is_symlink():
            info = path.lstat()
            if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != mode:
                raise ValueError('directory permission conflict: ' + str(path))
    for directory in [path for path in [PARENT, HOME, HOME / '.ssh', PARENT / 'staging'] if path.exists()]:
        acl = subprocess.run(['getfacl', '-cp', str(directory)], check=True, capture_output=True, text=True).stdout
        if any(line and not line.startswith(('user::', 'group::', 'other::')) for line in acl.splitlines()):
            raise ValueError('existing ACL conflict; administrator review required')
    if PARENT.exists():
        info = PARENT.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) not in (0o700, 0o710):
            raise ValueError('installation parent conflict')
        for child in PARENT.iterdir():
            if child.name == 'staging':
                info = child.lstat()
                if not stat.S_ISDIR(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o700 or info.st_uid not in (0, user.pw_uid if user else 0):
                    raise ValueError('staging conflict')
                if info.st_uid == 0 and any(child.iterdir()):
                    raise ValueError('archive old staging manually first')
            else:
                info = child.lstat()
                if info.st_uid != 0 or info.st_mode & 0o077 or not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
                    raise ValueError('legacy permissions conflict; no permissions changed')
    with tempfile.TemporaryDirectory() as temporary:
        candidate = Path(temporary) / 'sudoers'
        candidate.write_text(POLICY)
        run('visudo', '-cf', str(candidate))
    if not args.apply:
        print('PLAN validated; no account, key, service or data changes made')
        return
    if group is None:
        run('groupadd', '--system', GROUP)
    if user is None:
        run('useradd', '--no-create-home', '--user-group', '--home-dir', str(HOME), '--shell', '/bin/sh', '-p', '!', USER)
    run('usermod', '-a', '-G', GROUP, USER)
    user, group = pwd.getpwnam(USER), grp.getgrnam(GROUP)
    PARENT.mkdir(mode=0o700, exist_ok=True)
    for path, mode in directories:
        path.mkdir(mode=mode, exist_ok=True)
        path.chmod(mode)
    for path, (content, mode) in files.items():
        if not path.exists():
            with path.open('xb') as output:
                output.write(content)
            path.chmod(mode)
    staging = PARENT / 'staging'
    staging.mkdir(mode=0o700, exist_ok=True)
    os.chown(staging, user.pw_uid, group.gr_gid)
    os.chown(PARENT, 0, group.gr_gid)
    PARENT.chmod(0o710)
    run('visudo', '-cf', str(SUDOERS))
    print('Initialized fixed entries and dedicated account; no data or service operation performed')

if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Initialization stopped on a conflict; administrator review required', file=sys.stderr)
        sys.exit(1)
