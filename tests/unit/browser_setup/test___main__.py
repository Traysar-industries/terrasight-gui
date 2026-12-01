"""Tests of browser_setup/__main__.py: the command line, its sources and failures."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from browser_setup import __main__ as setup


class MainTests(unittest.TestCase):
    """main installs Pyodide unless skipped, then builds or copies the wheel."""

    def setUp(self):
        """A temporary vendor folder and captured output."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.vendor = Path(folder.name)
        self.out, self.err = io.StringIO(), io.StringIO()

    def run_main(self, argv):
        """Run main with fake installers; return (status, PyodideVendor mock, OnyxWheel mock)."""
        with patch.object(setup, 'PyodideVendor') as vendor, patch.object(setup, 'OnyxWheel') as wheel, \
                contextlib.redirect_stdout(self.out), contextlib.redirect_stderr(self.err):
            wheel.return_value.build.return_value = Path('w.whl')
            wheel.return_value.copy.return_value = Path('w.whl')
            status = setup.main(argv, self.vendor)
        return status, vendor, wheel

    def test_default_builds_from_the_sibling_checkout(self):
        status, vendor, wheel = self.run_main([])
        self.assertEqual(status, 0)
        vendor.return_value.install.assert_called_once()
        wheel.return_value.build.assert_called_once_with(setup.DEFAULT_ONYX)
        self.assertIn('Restart the dashboard', self.out.getvalue())

    def test_wheel_and_skip(self):
        status, vendor, wheel = self.run_main(['--wheel', 'x.whl', '--skip-pyodide'])
        self.assertEqual(status, 0)
        vendor.return_value.install.assert_not_called()
        wheel.return_value.copy.assert_called_once_with(Path('x.whl'))

    def test_failure_is_reported(self):
        with patch.object(setup, 'PyodideVendor') as vendor, contextlib.redirect_stderr(self.err):
            vendor.return_value.install.side_effect = ValueError('sha256 mismatch')
            self.assertEqual(setup.main([], self.vendor), 1)
        self.assertIn('sha256 mismatch', self.err.getvalue())


if __name__ == '__main__':
    unittest.main()
