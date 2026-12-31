#!/bin/sh
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
unset PYTHONPATH PYTHONHOME
[ "$#" -eq 0 ] || exit 1
exec /usr/bin/python3.11 -I -B /opt/poke-life/preflight.py
