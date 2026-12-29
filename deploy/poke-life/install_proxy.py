#!/usr/bin/env python3
"""Install the dedicated sync location, validate nginx, and reload with rollback."""
import datetime
import hashlib
from pathlib import Path
import shutil
import subprocess

vhost = Path('/www/server/panel/vhost/nginx/notes.oncew.com.conf')
limits = Path('/www/server/panel/vhost/nginx/00.poke-life-limits.conf')
pid = Path('/www/server/nginx/logs/nginx.pid')
nginx = '/www/server/nginx/sbin/nginx'
stage = Path('/opt/poke-life/staging')
stamp = datetime.datetime.utcnow().strftime('%Y%m%dT%H%M%SZ')
text = vhost.read_text()
if 'location ^~ /poke-life/' in text or limits.exists():
    raise RuntimeError('Existing sync proxy configuration; inspect before replacing')
anchor = '    location / {'
if text.count(anchor) != 1:
    raise RuntimeError('Cannot locate a unique root location')
backup = Path(str(vhost) + '.bak.poke-life.' + stamp)
shutil.copy2(str(vhost), str(backup))
master = pid.read_text().strip()
# Keep an exact second copy immediately before the write.
shutil.copy2(str(vhost), str(backup) + '.pre-swap')
try:
    limits.write_bytes((stage / 'nginx-limits.conf').read_bytes())
    vhost.write_text(text.replace(anchor, (stage / 'nginx-location.conf').read_text() + '\n' + anchor, 1))
    subprocess.run([nginx, '-t'], check=True)
    subprocess.run([nginx, '-s', 'reload'], check=True)
except Exception:
    shutil.copy2(str(backup), str(vhost))
    if limits.exists():
        limits.unlink()
    subprocess.run([nginx, '-t'], check=True)
    raise
if pid.read_text().strip() != master:
    raise RuntimeError('nginx master changed unexpectedly')
print('Proxy installed; nginx master unchanged: ' + master)
print('Rollback backup: ' + str(backup))
print('vhost sha256: ' + hashlib.sha256(vhost.read_bytes()).hexdigest())
