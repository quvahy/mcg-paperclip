import importlib.util
from pathlib import Path
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location('runtime', Path(__file__).with_name('runtime.py'))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)
IMAGE = 'ghcr.io/quvahy/mcg-paperclip@sha256:' + '1' * 64
SOURCE = Path(__file__).resolve().parents[2]
COMMIT = '2' * 40
IMAGE_ID = 'sha256:' + '3' * 64


class RuntimeTests(unittest.TestCase):
    def test_templates_keep_the_pinned_image_and_one_service_root(self):
        with patch.object(runtime, 'SOURCE', SOURCE):
            for mode in ('prod', 'dev'):
                text = runtime.overlay(mode, IMAGE)
                self.assertEqual(text.count('\n  paperclip:\n'), 1)
                self.assertEqual(text.count('services:\n'), 1)
                self.assertIn(IMAGE, text)
                self.assertNotIn('${MCG_PAPERCLIP_IMAGE', text)
                self.assertEqual('/opt/mcg-paperclip:/app' in text, mode == 'dev')

    def test_mutable_or_unrelated_images_are_rejected(self):
        for value in ('latest', 'ghcr.io/quvahy/mcg-paperclip:mcg', 'other/image:tag', IMAGE + '\n'):
            with self.assertRaises(ValueError):
                runtime.overlay('prod', value)

    def test_an_active_task_prevents_replacement_and_releases_our_drain(self):
        with tempfile.TemporaryDirectory() as temporary:
            override = Path(temporary) / 'compose.override.yaml'
            override.write_text('existing')
            api = Mock(side_effect=[{'draining': False}, {}, {'draining': True, 'quiescent': True}, {}])
            with patch.object(runtime, 'OVERRIDE', override), patch.object(runtime, 'SOURCE', SOURCE), \
                 patch.object(runtime, 'run') as run, patch.object(runtime, 'api', api), \
                 patch.object(runtime, 'prepare_image', return_value=(IMAGE, IMAGE_ID)), \
                 patch.object(runtime, 'status', return_value={}), \
                 patch.object(runtime, 'running_rows', return_value=1), \
                 patch.object(runtime.time, 'monotonic', side_effect=[0, 901]):
                with self.assertRaisesRegex(RuntimeError, 'did not drain'):
                    runtime.switch('prod', IMAGE)
                self.assertEqual(override.read_text(), 'existing')
                self.assertEqual(api.call_args.args, ('instance/task-drain', 'DELETE'))
                self.assertFalse(any('up' in call.args[0] for call in run.call_args_list))

    def test_existing_drain_is_not_taken_over(self):
        with tempfile.TemporaryDirectory() as temporary:
            override = Path(temporary) / 'compose.override.yaml'
            override.write_text('existing')
            api = Mock(return_value={'draining': True})
            with patch.object(runtime, 'OVERRIDE', override), patch.object(runtime, 'SOURCE', SOURCE), \
                 patch.object(runtime, 'run'), patch.object(runtime, 'api', api), \
                 patch.object(runtime, 'prepare_image', return_value=(IMAGE, IMAGE_ID)), \
                 patch.object(runtime, 'status', return_value={}):
                with self.assertRaisesRegex(RuntimeError, 'already active'):
                    runtime.switch('prod', IMAGE)
                self.assertEqual(api.call_count, 1)
                self.assertEqual(override.read_text(), 'existing')

    def test_commit_shorthand_is_pinned_and_checked_before_use(self):
        info = {'Id': IMAGE_ID, 'RepoDigests': [IMAGE],
                'Config': {'Labels': {'org.opencontainers.image.revision': COMMIT}}}
        with patch.object(runtime, 'run', return_value=Mock(stdout=json.dumps([info]))) as run:
            self.assertEqual(runtime.prepare_image(COMMIT), (IMAGE, IMAGE_ID))
            self.assertEqual(run.call_args.args[0][-1], 'ghcr.io/quvahy/mcg-paperclip:sha-' + COMMIT)
        for change in ({'RepoDigests': []}, {'RepoDigests': ['other/image@sha256:' + '1' * 64]},
                       {'Config': {'Labels': {'org.opencontainers.image.revision': 'wrong'}}}):
            with patch.object(runtime, 'run', return_value=Mock(stdout=json.dumps([{**info, **change}]))):
                with self.assertRaises(RuntimeError):
                    runtime.prepare_image(COMMIT)

    def test_missing_image_is_pulled_before_qualification(self):
        info = {'Id': IMAGE_ID, 'RepoDigests': [IMAGE], 'Config': {}}
        with patch.object(runtime, 'run', side_effect=[subprocess.CalledProcessError(1, 'inspect'),
                          Mock(), Mock(stdout=json.dumps([info]))]) as run:
            self.assertEqual(runtime.prepare_image(IMAGE), (IMAGE, IMAGE_ID))
            self.assertEqual(run.call_args_list[1].args[0], ['docker', 'pull', IMAGE])
        with patch.object(runtime, 'run', return_value=Mock(stdout=json.dumps([
                {**info, 'RepoDigests': [IMAGE.replace('1', '4')]}]))):
            with self.assertRaises(RuntimeError):
                runtime.prepare_image(IMAGE)

    def test_unqualified_image_cannot_start_docker_or_task_drain(self):
        with patch.object(runtime, 'run') as run, patch.object(runtime, 'api') as api:
            with self.assertRaises(ValueError):
                runtime.switch('prod', 'ghcr.io/quvahy/mcg-paperclip:mcg')
            run.assert_not_called()
            api.assert_not_called()

    def test_repeated_healthy_mode_is_a_noop(self):
        for mode in ('prod', 'dev'):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                (root / 'node_modules').mkdir()
                binary = root / 'packages/paperclip-runner/dist/bin/paperclip-runnerd'
                binary.parent.mkdir(parents=True)
                binary.touch()
                content = 'same selected overlay'
                override = root / 'compose.override.yaml'
                override.write_text(content)
                selected = root / 'runtime-image'
                current = {'mode': mode, 'imageId': IMAGE_ID, 'status': 'ok',
                           'devServer': {'enabled': True} if mode == 'dev' else None}
                with patch.object(runtime, 'SOURCE', root), patch.object(runtime, 'OVERRIDE', override), \
                     patch.object(runtime, 'IMAGE', selected), patch.object(runtime, 'overlay', return_value=content), \
                     patch.object(runtime, 'prepare_image', return_value=(IMAGE, IMAGE_ID)), \
                     patch.object(runtime, 'status', return_value=current), patch.object(runtime, 'run') as run, \
                     patch.object(runtime, 'api') as api, patch('builtins.print'):
                    runtime.switch(mode, IMAGE)
                    api.assert_not_called()
                    run.assert_not_called()
                    self.assertEqual(selected.read_text(), IMAGE + '\n')
                    self.assertEqual(override.read_text(), content)

    def test_wrong_running_image_is_not_mistaken_for_a_noop(self):
        with tempfile.TemporaryDirectory() as temporary:
            override = Path(temporary) / 'compose.override.yaml'
            override.write_text('same selected overlay')
            current = {'mode': 'prod', 'imageId': 'other-image', 'status': 'ok', 'devServer': None}
            api = Mock(return_value={'draining': True})
            with patch.object(runtime, 'SOURCE', SOURCE), patch.object(runtime, 'OVERRIDE', override), \
                 patch.object(runtime, 'overlay', return_value=override.read_text()), \
                 patch.object(runtime, 'prepare_image', return_value=(IMAGE, IMAGE_ID)), \
                 patch.object(runtime, 'status', return_value=current), patch.object(runtime, 'api', api):
                with self.assertRaisesRegex(RuntimeError, 'already active'):
                    runtime.switch('prod', IMAGE)
                api.assert_called_once_with('instance/task-drain')

    def test_new_release_replaces_only_app_and_clears_drain_after_health(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            override = root / 'compose.override.yaml'
            override.write_text('old overlay')
            selected = root / 'runtime-image'
            current = {'mode': 'prod', 'imageId': IMAGE_ID, 'status': 'ok', 'devServer': None}
            api = Mock(side_effect=[{'draining': False}, {}, {'draining': True, 'quiescent': True}, {}])
            with patch.object(runtime, 'SOURCE', SOURCE), patch.object(runtime, 'OVERRIDE', override), \
                 patch.object(runtime, 'IMAGE', selected), \
                 patch.object(runtime, 'prepare_image', return_value=(IMAGE, IMAGE_ID)), \
                 patch.object(runtime, 'status', side_effect=[{}, current]), \
                 patch.object(runtime, 'running_rows', return_value=0), patch.object(runtime, 'api', api), \
                 patch.object(runtime, 'run', return_value=Mock(stdout=json.dumps([{'Image': IMAGE_ID}]))) as run, \
                 patch('builtins.print'):
                runtime.switch('prod', COMMIT)
                replacements = [call.args[0] for call in run.call_args_list if 'up' in call.args[0]]
                self.assertEqual(len(replacements), 1)
                self.assertEqual(replacements[0][-1], 'paperclip')
                self.assertIn('--no-deps', replacements[0])
                self.assertEqual(selected.read_text(), IMAGE + '\n')
                self.assertIn(IMAGE, override.read_text())
                self.assertEqual(api.call_args.args, ('instance/task-drain', 'DELETE'))

    def test_status_distinguishes_running_image_and_source_changes(self):
        container = {'Image': IMAGE_ID, 'Config': {'Image': IMAGE}, 'Mounts': []}
        for code, dirty, expected in ((0, ' M file.py', True), (128, '', None)):
            with patch.object(runtime, 'run', return_value=Mock(stdout=json.dumps([container]))), \
                 patch.object(runtime, 'api', return_value={'status': 'ok', 'commit': 'installed'}), \
                 patch.object(runtime.subprocess, 'run', side_effect=[
                     Mock(returncode=code, stdout=COMMIT if code == 0 else ''),
                     Mock(returncode=code, stdout=dirty)]):
                actual = runtime.status()
                self.assertEqual(actual['commit'], 'installed')
                self.assertEqual(actual['sourceCommit'], COMMIT if code == 0 else None)
                self.assertEqual(actual['sourceDirty'], expected)
                self.assertEqual(actual['imageId'], IMAGE_ID)


if __name__ == '__main__':
    unittest.main()
