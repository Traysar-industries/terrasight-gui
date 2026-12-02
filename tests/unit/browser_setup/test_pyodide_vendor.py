"""Tests of browser_setup/pyodide_vendor.py: checked downloads of the Pyodide runtime and numpy."""
import hashlib
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from browser_setup import pyodide_vendor
from browser_setup.pyodide_vendor import CORE_URL, PACKAGE_URL, RUNTIME_FILES, PyodideVendor, checked

NUMPY = b'numpy wheel bytes'
LOCK = json.dumps({'packages': {'numpy': {'file_name': 'numpy-9-cp314.whl',
                                          'sha256': hashlib.sha256(NUMPY).hexdigest()}}}).encode()


def core_archive(skip=()):
    """A core archive with every runtime file (the lock file holds LOCK), minus ``skip``."""
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w:bz2') as tar:
        for name in RUNTIME_FILES:
            if name in skip:
                continue
            data = LOCK if name == 'pyodide-lock.json' else name.encode()
            info = tarfile.TarInfo(f'pyodide/{name}')
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


class VendorTests(unittest.TestCase):
    """install writes the runtime files and checked packages; bad hashes are refused."""

    def setUp(self):
        """A temporary vendor folder."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name) / 'pyodide'

    def fetcher(self, archive, numpy=NUMPY):
        """A fake download of the core archive and the numpy wheel."""
        return lambda url: {CORE_URL: archive, PACKAGE_URL + 'numpy-9-cp314.whl': numpy}[url]

    def test_install_writes_runtime_and_numpy(self):
        archive = core_archive()
        with patch.object(pyodide_vendor, 'CORE_SHA256', hashlib.sha256(archive).hexdigest()):
            written = PyodideVendor(self.folder, self.fetcher(archive)).install()
        self.assertEqual(sorted(p.name for p in written), sorted([*RUNTIME_FILES, 'numpy-9-cp314.whl']))
        self.assertEqual((self.folder / 'numpy-9-cp314.whl').read_bytes(), NUMPY)

    def test_tampered_downloads_are_refused(self):
        archive = core_archive()
        with self.assertRaisesRegex(ValueError, 'core archive does not match'):
            PyodideVendor(self.folder, self.fetcher(archive)).install()
        with patch.object(pyodide_vendor, 'CORE_SHA256', hashlib.sha256(archive).hexdigest()), \
                self.assertRaisesRegex(ValueError, 'numpy-9-cp314.whl does not match'):
            PyodideVendor(self.folder, self.fetcher(archive, b'other')).install()

    def test_missing_runtime_file(self):
        archive = core_archive(skip=('pyodide.asm.wasm',))
        with patch.object(pyodide_vendor, 'CORE_SHA256', hashlib.sha256(archive).hexdigest()), \
                self.assertRaisesRegex(ValueError, 'core archive has no pyodide.asm.wasm'):
            PyodideVendor(self.folder, self.fetcher(archive)).install()

    def test_package_missing_from_the_lock_file(self):
        with self.assertRaisesRegex(ValueError, 'has no package numpy'):
            PyodideVendor.lock_entry({'packages': {}}, 'numpy')

    def test_checked(self):
        self.assertEqual(checked(b'x', hashlib.sha256(b'x').hexdigest(), 'x'), b'x')


if __name__ == '__main__':
    unittest.main()
