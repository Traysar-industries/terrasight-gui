"""Download the pinned Pyodide runtime and numpy into ``web/vendor/pyodide`` for the pages to load.

Only what the pages need is kept: the runtime files from the release's core
archive (checked against ``CORE_SHA256``) and the packages in ``PACKAGES``
from the Pyodide CDN (each checked against the sha256 in the release's
``pyodide-lock.json``). The folder is git-ignored; the servers serve its files
by name, so the pages load Pyodide with ``indexURL`` = ``/``.
"""
from __future__ import annotations

import hashlib
import io
import json
import tarfile
import urllib.request
from pathlib import Path
from typing import Callable

VERSION = '314.0.8'
CORE_URL = f'https://github.com/pyodide/pyodide/releases/download/{VERSION}/pyodide-core-{VERSION}.tar.bz2'
CORE_SHA256 = 'ff3e5f9d9bc8e98ff30b99515535fc24d375994f47a978c61975d653e162ca37'
PACKAGE_URL = f'https://cdn.jsdelivr.net/pyodide/v{VERSION}/full/'
RUNTIME_FILES = ('pyodide.js', 'pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'pyodide-lock.json',
                 'python_stdlib.zip')
PACKAGES = ('numpy',)

Fetch = Callable[[str], bytes]


def download(url: str) -> bytes:
    """The bytes at ``url`` (60 s timeout)."""
    with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310  (fixed https URLs)
        return response.read()


def checked(data: bytes, sha256: str, name: str) -> bytes:
    """``data`` when its sha256 is ``sha256``; ValueError naming ``name`` otherwise."""
    if hashlib.sha256(data).hexdigest() != sha256:
        raise ValueError(f'{name} does not match its published sha256; download refused')
    return data


class PyodideVendor:
    """Puts the pinned runtime and packages into ``folder``."""

    def __init__(self, folder: Path, fetch: Fetch = download) -> None:
        """Write into ``folder``; ``fetch`` downloads a URL."""
        self.folder, self.fetch = Path(folder), fetch

    def install(self) -> list[Path]:
        """Download, check and write every file; return the written paths."""
        self.folder.mkdir(parents=True, exist_ok=True)
        written = self.runtime()
        lock = json.loads((self.folder / 'pyodide-lock.json').read_text(encoding='utf-8'))
        return written + [self.package(self.lock_entry(lock, name)) for name in PACKAGES]

    @staticmethod
    def lock_entry(lock: dict, name: str) -> dict[str, str]:
        """The ``pyodide-lock.json`` entry of package ``name``; ValueError when the release has none."""
        try:
            return lock['packages'][name]
        except KeyError:
            raise ValueError(f'Pyodide {VERSION} has no package {name}') from None

    def runtime(self) -> list[Path]:
        """Extract RUNTIME_FILES from the checked core archive."""
        archive = checked(self.fetch(CORE_URL), CORE_SHA256, 'the Pyodide core archive')
        written = []
        with tarfile.open(fileobj=io.BytesIO(archive), mode='r:bz2') as tar:
            for name in RUNTIME_FILES:
                try:
                    member = tar.extractfile(f'pyodide/{name}')
                except KeyError:  # not in the archive (None: present but not a regular file)
                    member = None
                if member is None:
                    raise ValueError(f'the Pyodide core archive has no {name}')
                written.append(self._write(name, member.read()))
        return written

    def package(self, entry: dict[str, str]) -> Path:
        """Download one package wheel named in the lock file and check its sha256."""
        name = entry['file_name']
        return self._write(name, checked(self.fetch(PACKAGE_URL + name), entry['sha256'], name))

    def _write(self, name: str, data: bytes) -> Path:
        """Write ``data`` to ``name`` in the folder."""
        path = self.folder / Path(name).name
        path.write_bytes(data)
        return path
