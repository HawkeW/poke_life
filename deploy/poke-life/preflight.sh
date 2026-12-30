#!/bin/sh
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
unset PYTHONPATH PYTHONHOME
exec /usr/bin/python3 -I -B /opt/poke-life/preflight.py "$@"
