#!/usr/bin/env python3
"""Online SQLite backup; run as root, keep the newest seven successful snapshots."""
import datetime
import os
from pathlib import Path
import sqlite3

os.umask(0o077)
source = Path('/var/lib/poke-life/sync.sqlite3')
folder = Path('/var/backups/poke-life')
folder.mkdir(mode=0o700, parents=True, exist_ok=True)
stamp = datetime.datetime.utcnow().strftime('%Y%m%dT%H%M%S%fZ')
temporary = folder / (stamp + '.sqlite3.partial')
final = folder / (stamp + '.sqlite3')
with sqlite3.connect('file:' + str(source) + '?mode=ro', uri=True) as src:
    with sqlite3.connect(str(temporary)) as dst:
        src.backup(dst)
        if dst.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise RuntimeError('backup integrity check failed')
temporary.rename(final)
for old in sorted(folder.glob('*.sqlite3'), reverse=True)[7:]:
    old.unlink()
print('Backup verified: ' + str(final))
