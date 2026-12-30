"""Portable adapter tests; do not claim real Linux/Podman execution."""
import importlib.util
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('entry', Path(__file__).with_name('linux_acceptance_entry.py'))
entry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(entry)
spec = importlib.util.spec_from_file_location('acceptance', Path(__file__).with_name('linux_acceptance.py'))
acceptance = importlib.util.module_from_spec(spec)
spec.loader.exec_module(acceptance)


class AdapterTests(unittest.TestCase):
    def test_initialization_fixture_uses_shared_identity_contract(self):
        spec = importlib.util.spec_from_file_location('initialization_fixture', Path(__file__).with_name('linux_initialization_acceptance.py'))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        entry.validate_config(module.fixture_config('a' * 12, 48000))

    def setUp(self):
        suffix = 'a' * 12
        self.config = dict(root='/var/lib/poke-life-acceptance-' + suffix, port=48000,
                           name='poke-accept-' + suffix, user='plu' + suffix,
                           group='plg' + suffix, backup_name='poke-accept-backup-' + suffix)

    def test_config_rejects_production_paths_and_mismatched_names(self):
        entry.validate_config(self.config)
        for field, value in [('root', '/opt/poke-life'), ('root', '/tmp/../opt/poke-life'), ('name', 'poke-life-sync'), ('backup_name', 'poke-life-backup'), ('port', 0), ('port', '48000')]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                entry.validate_config({**self.config, field: value})

    def test_launcher_disables_bytecode_before_loading_checked_install(self):
        path = str(Path(__file__).with_name('linux_acceptance_entry.py').resolve())
        code = 'import runpy,sys; assert not sys.dont_write_bytecode; runpy.run_path(sys.argv[1],run_name="fixture"); assert sys.dont_write_bytecode'
        subprocess.run([sys.executable, '-I', '-c', code, path], check=True, capture_output=True)

    def test_only_external_edges_are_mapped_to_loopback_and_fixture_backup(self):
        run, health = Mock(return_value='real-result'), Mock()
        module = types.SimpleNamespace(run=run, health=health, main=Mock(), upgrade=Mock())
        main, upgrade = module.main, module.upgrade
        entry.configure(module, self.config)
        module.run('systemctl', 'start', 'poke-life-backup.service')
        run.assert_called_with('systemctl', 'start', self.config['backup_name'] + '.service')
        module.run('podman', 'load', '-i', 'fixture.tar')
        run.assert_called_with('podman', 'load', '-i', 'fixture.tar')
        for url in ['http://127.0.0.1:3840/health', 'https://notes.oncew.com/poke-life/health']:
            module.health(url)
            health.assert_called_with('http://127.0.0.1:48000/health')
        with self.assertRaises(ValueError):
            module.health('https://unexpected.invalid/health')
        with patch.object(entry, 'loopback_websocket') as ws:
            module.websocket('synthetic-token')
            ws.assert_called_once_with('synthetic-token', 48000)
        self.assertIs(module.main, main)
        self.assertIs(module.upgrade, upgrade)
        self.assertTrue(str(module.STAGING).replace('\\', '/').endswith('/install/staging'))

    def test_state_checks_resource_identity_and_initial_pidfile(self):
        image = 'a' * 64
        container = {'Image': image, 'State': {'Running': True, 'Pid': 123}, 'ConmonPidFile': '/fixture/conmon.pid',
                     'Config': {'User': '10001:10001', 'Env': ['LIFE_DB=/data/sync.sqlite3', 'LIFE_LISTEN=0.0.0.0:3840']},
                     'HostConfig': {'Memory': 192 * 1024 * 1024, 'PidsLimit': 128, 'CpuPeriod': 100000,
                                    'CpuQuota': 100000, 'ReadonlyRootfs': True, 'SecurityOpt': ['no-new-privileges'],
                                    'PortBindings': {'3840/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '48000'}]}},
                     'Mounts': [{'Source': str(Path('/fixture/data')), 'Destination': '/data'}]}
        identity = {'Id': 'sha256:' + image, 'Architecture': 'amd64', 'Os': 'linux', 'Labels': {'acceptance.version': 'old'}}
        module = types.SimpleNamespace(NAME='fixture', UNIT=Path('/fixture/unit'), DATA=Path('/fixture/data'),
                                       health=Mock(), config_id=lambda value: value.removeprefix('sha256:'))
        def command(*args, **kwargs):
            text = '456'
            if args[:2] == ('podman', 'inspect'):
                text = json.dumps([container])
            if args[:3] == ('podman', 'image', 'inspect'):
                text = json.dumps([identity])
            return subprocess.CompletedProcess(args, 0, stdout=text)
        def read(path, *args, **kwargs):
            if str(path).replace('\\', '/') == '/proc/123/status':
                return 'CapEff:\t00000000\nCapBnd:\t00000000\nNoNewPrivs:\t1\nUid:\t10001\t10001\t10001\t10001\nGid:\t10001\t10001\t10001\t10001\n'
            return '456' if path.name == 'conmon.pid' else '[Service]\nPIDFile=/fixture/conmon.pid\n'
        with patch.object(acceptance, 'run', side_effect=command), patch.object(Path, 'read_text', read), patch.object(acceptance.os, 'kill'):
            acceptance.assert_state(module, image, 48000, 'old')
            container['HostConfig']['Memory'] = 0
            with self.assertRaises(AssertionError):
                acceptance.assert_state(module, image, 48000, 'old')
            container['HostConfig']['Memory'] = 192 * 1024 * 1024
            container['ConmonPidFile'] = '/fixture/wrong.pid'
            with self.assertRaises(AssertionError):
                acceptance.assert_state(module, image, 48000, 'old')

    def test_audit_assertions_check_sqlite_preservation_success_and_auto_rollback(self):
        from contextlib import closing
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ['state', 'backups', 'data']:
                (root / name).mkdir()
            source, backup = root / 'data' / 'sync.sqlite3', root / 'backups' / 'fresh.sqlite3'
            with closing(sqlite3.connect(source)) as db:
                db.executescript("CREATE TABLE accounts(id TEXT); CREATE TABLE devices(id TEXT); INSERT INTO accounts VALUES('synthetic-account'); INSERT INTO devices VALUES('synthetic-device');")
                with closing(sqlite3.connect(backup)) as destination:
                    db.backup(destination)
            snapshot = acceptance.database_snapshot(source)
            before = {'Image': 'a' * 64, 'Config': {'Image': 'old-version'}, 'ConmonPidFile': '/fixture/old.pid'}
            image = {'sha': 'b' * 40, 'id': 'c' * 64}
            audit = {'sha': image['sha'], 'config_id': image['id'], 'sha256': 'checksum', 'old_image': before['Image'],
                     'old_version': 'old-version', 'old_unit': 'PIDFile=/fixture/old.pid', 'backup': str(backup), 'result': 'success'}
            path = root / 'state' / 'record.json'
            path.write_text(json.dumps(audit))
            acceptance.assert_audit(root, image, before, 'checksum', 'success', snapshot)
            audit.update(result='rolled-back', failed_stage='verify-new', stage='verify-old', error={'type': 'HTTPError'})
            path.write_text(json.dumps(audit))
            acceptance.assert_audit(root, image, before, 'checksum', 'rolled-back', snapshot)
            with closing(sqlite3.connect(source)) as db:
                db.execute('DELETE FROM devices')
                db.commit()
            with self.assertRaises(AssertionError):
                acceptance.assert_audit(root, image, before, 'checksum', 'rolled-back', snapshot)


if __name__ == '__main__':
    unittest.main()
