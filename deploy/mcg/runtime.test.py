import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location('runtime', Path(__file__).with_name('runtime.py'))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)
IMAGE = 'ghcr.io/quvahy/mcg-paperclip@sha256:' + '1' * 64
SOURCE = Path(__file__).resolve().parents[2]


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
                 patch.object(runtime, 'run'), patch.object(runtime, 'api', api):
                with self.assertRaisesRegex(RuntimeError, 'already active'):
                    runtime.switch('prod', IMAGE)
                self.assertEqual(api.call_count, 1)
                self.assertEqual(override.read_text(), 'existing')


if __name__ == '__main__':
    unittest.main()
