"""Tests of browser_setup/__main__.py: the command line, its sources and failures."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from browser_setup import __main__ as setup


class MainTests(unittest.TestCase):
    """main installs Pyodide unless skipped, then the newest released wheel or the given one."""

    def setUp(self):
        """A temporary vendor folder, a fake release and captured output."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.vendor = Path(folder.name)
        self.out, self.err = io.StringIO(), io.StringIO()
        self.release = Mock()
        self.release.download.side_effect = lambda folder: Path(folder) / 'released.whl'

    def run_main(self, argv):
        """Run main with fake installers; return (status, PyodideVendor mock, OnyxWheel mock)."""
        with patch.object(setup, 'PyodideVendor') as vendor, patch.object(setup, 'OnyxWheel') as wheel, \
                contextlib.redirect_stdout(self.out), contextlib.redirect_stderr(self.err):
            wheel.return_value.copy.return_value = Path('w.whl')
            status = setup.main(argv, self.vendor, self.release)
        return status, vendor, wheel

    def test_default_installs_the_newest_release(self):
        status, vendor, wheel = self.run_main([])
        self.assertEqual(status, 0)
        vendor.return_value.install.assert_called_once()
        self.release.download.assert_called_once()
        self.assertEqual(wheel.return_value.copy.call_args.args[0].name, 'released.whl')
        self.assertIn('Restart the dashboard', self.out.getvalue())

    def test_wheel_and_skip(self):
        status, vendor, wheel = self.run_main(['--wheel', 'x.whl', '--skip-pyodide'])
        self.assertEqual(status, 0)
        vendor.return_value.install.assert_not_called()
        wheel.return_value.copy.assert_called_once_with(Path('x.whl'))
        self.release.download.assert_not_called()

    def test_onyx_is_never_built_here(self):
        with contextlib.redirect_stderr(self.err), self.assertRaises(SystemExit):
            setup.parse_args(['--onyx', '.'])

    def test_release_failure_is_reported(self):
        self.release.download.side_effect = RuntimeError('gh release list failed: gh auth login')
        status, _, _ = self.run_main(['--skip-pyodide'])
        self.assertEqual(status, 1)
        self.assertIn('gh auth login', self.err.getvalue())

    def test_failure_is_reported(self):
        with patch.object(setup, 'PyodideVendor') as vendor, contextlib.redirect_stderr(self.err):
            vendor.return_value.install.side_effect = ValueError('sha256 mismatch')
            self.assertEqual(setup.main([], self.vendor), 1)
        self.assertIn('sha256 mismatch', self.err.getvalue())


if __name__ == '__main__':
    unittest.main()
