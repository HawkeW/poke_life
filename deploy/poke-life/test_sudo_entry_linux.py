"""Root-only disposable Linux sudo boundary test; random fixture paths only.

Executes actual wrappers and input parser; root business operations are replaced
by a fixed fixture receipt, so this does not claim systemd upgrade acceptance.
"""
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid


def main():
    if sys.platform != 'linux' or os.geteuid() != 0:
        raise SystemExit('disposable root Linux required')
    base = Path(__file__).parent
    root = Path('/var/lib') / ('poke-sudo-' + uuid.uuid4().hex[:8])
    root.mkdir(mode=0o700)
    user = 'pls' + uuid.uuid4().hex[:8]
    policy = Path('/etc/sudoers.d') / user
    def run(*args, input=None):
        return subprocess.run(args, input=input, capture_output=True, text=True, timeout=20)
    try:
        assert run('useradd', '--no-create-home', '--user-group', user).returncode == 0
        root.chmod(0o711)
        for name in ['upgrade.sh', 'preflight.sh']:
            (root / name).write_text((base / name).read_text().replace('/opt/poke-life/', str(root) + '/'))
            (root / name).chmod(0o700)
        shutil.copyfile(base / 'upgrade.py', root / 'parser.py')
        (root / 'parser.py').chmod(0o600)
        common = 'import os,sys\nassert os.geteuid()==0 and sys.flags.isolated and sys.dont_write_bytecode\nassert sys.version_info[:2]==(3,11) and len(sys.argv)==1\n'
        (root / 'upgrade.py').write_text(common + 'import importlib.util\ns=importlib.util.spec_from_file_location("parser",' + repr(str(root / 'parser.py')) + ');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nassert m.read_identities(sys.stdin.buffer)==["a"*40,"b"*64,"c"*64]\nprint("UPGRADE_BOUNDARY_PASS")\n')
        (root / 'preflight.py').write_text(common + 'print("PREFLIGHT_BOUNDARY_PASS")\n')
        for name in ['upgrade.py', 'preflight.py']: (root / name).chmod(0o600)
        upgrade = str(root / 'upgrade.sh'); preflight = str(root / 'preflight.sh')
        prefix = ['runuser', '-u', user, '--', 'sudo', '-n']
        payload = 'a' * 40 + ' ' + 'b' * 64 + ' ' + 'c' * 64 + '\n'
        # Old regex is not supported by sudo 1.9.5; it must not silently grant entry.
        policy.write_text(user + ' ALL=(root) NOPASSWD: ' + upgrade + ' ^[0-9a-f]{40} [0-9a-f]{64} [0-9a-f]{64}$\n'); policy.chmod(0o440)
        assert run(*prefix, upgrade, 'a' * 40, 'b' * 64, 'c' * 64).returncode != 0
        assert run(*prefix, upgrade, input=payload).returncode != 0
        policy.write_text(user + ' ALL=(root) NOPASSWD: ' + upgrade + ' "", ' + preflight + ' ""\n')
        assert run('visudo', '-cf', str(policy)).returncode == 0
        assert run(*prefix, upgrade, input=payload).stdout.strip() == 'UPGRADE_BOUNDARY_PASS'
        assert run(*prefix, preflight).stdout.strip() == 'PREFLIGHT_BOUNDARY_PASS'
        for args in [[upgrade, ''], [upgrade, 'x'], [preflight, 'x'], [upgrade, 'a' * 40, 'b' * 64, 'c' * 64], ['/usr/bin/true'], ['/usr/bin/python3.11', '-c', 'pass']]:
            assert run(*prefix, *args, input=payload).returncode != 0
        for data in ['', payload + 'extra', payload + payload, payload[:-1]]:
            assert run(*prefix, upgrade, input=data).returncode != 0
        assert run(*prefix, upgrade, input='a' * 172).returncode != 0
        print('PASS real sudo version: ' + run('sudo', '--version').stdout.splitlines()[0])
        print('PASS exact empty-argument sudo, wrappers Python3.11 isolation, strict input, old-rule denial and arbitrary-command denial')
    finally:
        policy.unlink(missing_ok=True)
        run('userdel', user)
        shutil.rmtree(root)


if __name__ == '__main__': main()
