"""Administrator-only fixed one-time preparation; do not add this to sudoers."""
import importlib.util
import os
from pathlib import Path
import sys

if os.geteuid() != 0 or sys.argv[1:] not in [['--prepare'], ['--check']]:
    raise SystemExit('Run as administrator with --prepare or --check')
spec = importlib.util.spec_from_file_location('trusted_upgrade', Path(__file__).resolve().with_name('upgrade.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
if sys.argv[1] == '--prepare':
    module.prepare_layout()
else:
    module.check_layout()
