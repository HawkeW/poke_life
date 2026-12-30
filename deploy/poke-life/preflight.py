"""Root-only read-only checks. Invoke with python3 -I -B; never starts services."""
import importlib.util
import os
from pathlib import Path
import sqlite3
import stat
import sys
from contextlib import closing

sys.dont_write_bytecode = True

def main():
    if os.geteuid() != 0 or len(sys.argv) != 1:
        raise ValueError('fixed root entry only')
    spec = importlib.util.spec_from_file_location('upgrade', Path(__file__).with_name('upgrade.py'))
    u = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(u)
    u.check_layout()
    for name in ['upgrade.sh', 'upgrade.py', 'preflight.sh', 'preflight.py']:
        u.secure(Path('/opt/poke-life') / name)
    u.run('visudo', '-cf', '/etc/sudoers.d/poke-life-upgrade')
    token = u.secure(u.CONFIG / 'acceptance-token')
    approvals = __import__('json').loads(u.secure(u.CONFIG / 'compatibility.json'))
    if not isinstance(approvals, dict):
        raise ValueError('invalid approvals')
    source = u.DATA / 'sync.sqlite3'
    if not stat.S_ISREG(source.lstat().st_mode) or source.stat().st_size == 0:
        raise ValueError('missing database')
    # Do not open a live WAL database: SQLite can create shm even for mode=ro.
    backups = sorted(u.BACKUPS.glob('*.sqlite3'))
    if not backups:
        raise ValueError('missing existing backup')
    backup = backups[-1]
    if not stat.S_ISREG(backup.lstat().st_mode):
        raise ValueError('unsafe backup')
    with closing(sqlite3.connect(backup.as_uri() + '?mode=ro&immutable=1', uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise ValueError('invalid backup')
        for table in ['accounts', 'devices']:
            db.execute('SELECT count(*) FROM ' + table).fetchone()
    u.run('systemctl', 'is-active', 'poke-life-backup.timer')
    u.verify(token)
    print('PASS read-only layout, services, container, existing backup and health/authorization; migration approval not certified')

if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('FAIL read-only preflight; administrator must inspect locally', file=sys.stderr)
        sys.exit(1)
