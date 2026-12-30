#!/bin/sh
# Install this wrapper and its Python module root-owned; never execute staging code.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
unset PYTHONPATH PYTHONHOME
exec /usr/bin/python3 -I /opt/poke-life/upgrade.py "$@"
