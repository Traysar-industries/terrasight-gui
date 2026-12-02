"""Tests of browser_setup/onyx_wheel.py: building or copying the onyx wheel, its manifest and version check."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from browser_setup.onyx_wheel import MANIFEST, ROUTER, OnyxWheel, installed_version

WHEEL = 'onyx_calibration-1.2.3-py3-none-any.whl'


class OnyxWheelTests(unittest.TestCase):
    """build runs onyx's builder; copy takes a wheel; both publish the manifest."""

    def setUp(self):
        """A temporary wheel folder."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.folder = self.root / 'vendor' / 'onyx'
        self.command: list[str] = []
        self.cwd = Path()

    def builder(self, returncode=0):
        """A fake ``python -m distribution`` that writes the wheel and prints its path."""
        def run(command, cwd):
            self.command, self.cwd = list(command), cwd
            out = Path(command[-1])
            if returncode == 0:
                (out / WHEEL).write_bytes(b'wheel')
            return subprocess.CompletedProcess(command, returncode, f'{out / WHEEL}\n' if returncode == 0 else '',
                                               'pip wheel failed')
        return run

    def test_build_uses_onyx_and_writes_the_manifest(self):
        (self.folder).mkdir(parents=True)
        (self.folder / 'onyx_calibration-1.0.0-py3-none-any.whl').write_bytes(b'old')
        wheel = OnyxWheel(self.folder, self.builder()).build(self.root / 'terrasight-simulations-and-algorithms')
        self.assertEqual(wheel.name, WHEEL)
        self.assertEqual(self.command[1:4], ['-m', 'distribution', '--out'])
        self.assertEqual(self.cwd, self.root / 'terrasight-simulations-and-algorithms')
        self.assertEqual(json.loads((self.folder / MANIFEST).read_text()),
                         {'wheel': WHEEL, 'version': '1.2.3', 'api': 'onyx_api.py'})
        self.assertEqual([p.name for p in self.folder.glob('*.whl')], [WHEEL])
        self.assertEqual((self.folder / 'onyx_api.py').read_bytes(), ROUTER.read_bytes())

    def test_build_failure(self):
        with self.assertRaisesRegex(RuntimeError, 'pip wheel failed'):
            OnyxWheel(self.folder, self.builder(1)).build(self.root)

    def test_copy_and_versions(self):
        source = self.root / WHEEL
        source.write_bytes(b'wheel')
        wheels = OnyxWheel(self.folder)
        self.assertEqual(wheels.copy(source).read_bytes(), b'wheel')
        self.assertEqual(wheels.copy(self.folder / WHEEL).name, WHEEL)  # already in place
        self.assertEqual(wheels.served_version(), '1.2.3')
        self.assertIsNone(wheels.version_warning('1.2.3'))
        self.assertIn('onyx 1.2.3 but this server imports onyx 9.9.9', wheels.version_warning('9.9.9') or '')

    def test_copy_publishes_the_router_too(self):
        source = self.root / WHEEL
        source.write_bytes(b'wheel')
        router = self.root / 'onyx_api.py'
        router.write_text('API = None\n')
        OnyxWheel(self.folder, router=router).copy(source)
        self.assertEqual((self.folder / 'onyx_api.py').read_text(), 'API = None\n')
        self.assertEqual(json.loads((self.folder / MANIFEST).read_text())['api'], 'onyx_api.py')

    def test_missing_manifest(self):
        wheels = OnyxWheel(self.folder)
        self.assertIsNone(wheels.served_version())
        self.assertIn('wheel is missing', wheels.version_warning('1.0.0') or '')

    def test_installed_version_of_this_environment(self):
        version = installed_version()
        self.assertTrue(version is None or version.count('.') == 2)


if __name__ == '__main__':
    unittest.main()
