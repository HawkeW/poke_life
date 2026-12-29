#!/usr/bin/env bash
set -euo pipefail
cd /opt/poke-life/staging
/usr/bin/python3.11 -c 'import sqlite3; assert hasattr(sqlite3.Connection, "backup")'
image='docker.io/library/poke-life-sync:0.4.3'
if podman container exists poke-life-sync; then
    echo 'Existing container found; inspect and use the documented upgrade procedure.' >&2
    exit 1
fi
if test -e /var/lib/poke-life/sync.sqlite3; then
    echo 'Existing database found; refusing an unattended first deployment.' >&2
    exit 1
fi
podman load -i image.tar.gz
podman image inspect "$image" --format '{{.Id}}'
install -d -m 700 /var/lib/poke-life /var/backups/poke-life
chown 10001:10001 /var/lib/poke-life
podman create --name poke-life-sync --pull=never \
    --memory=192m --cpus=1 --pids-limit=128 \
    --read-only --cap-drop=all --security-opt=no-new-privileges \
    --log-opt=max-size=10mb \
    -p 127.0.0.1:3840:3840 \
    -v /var/lib/poke-life:/data:Z \
    "$image"
podman generate systemd --name poke-life-sync --time 30 > /etc/systemd/system/poke-life-sync.service
install -m 700 backup.py /opt/poke-life/backup.py
install -m 644 poke-life-backup.service poke-life-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now poke-life-sync.service
for attempt in {1..15}; do
    if curl --fail --silent http://127.0.0.1:3840/health; then break; fi
    sleep 1
done
curl --fail --silent http://127.0.0.1:3840/health
systemctl enable --now poke-life-backup.timer
systemctl start poke-life-backup.service
systemctl is-active poke-life-sync.service poke-life-backup.timer
podman inspect poke-life-sync --format 'memory={{.HostConfig.Memory}} pid={{.State.Pid}} running={{.State.Running}}'
