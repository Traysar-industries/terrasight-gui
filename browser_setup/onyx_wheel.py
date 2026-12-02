"""The onyx-calibration wheel the pages load in Pyodide, and its manifest ``onyx-wheel.json``.

``OnyxWheel.build`` asks a terrasight-simulations-and-algorithms checkout to build its wheel
(``python -m distribution --out``: the build code is onyx's) and ``copy``
takes an already built wheel (on the Pi). Both copy this project's call
router ``browser_api/onyx_api.py`` beside it and write ``onyx-wheel.json``
(wheel file name, version and router file name), which the pages read to
find them. ``version_warning`` tells a server when the served wheel differs from
the onyx it imports itself, so browser and server never run different onyx.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from importlib import metadata
from pathlib import Path
from typing import Callable, Optional, Sequence

DISTRIBUTION = 'onyx-calibration'
MANIFEST = 'onyx-wheel.json'
ROUTER = Path(__file__).resolve().parents[1] / 'browser_api' / 'onyx_api.py'
"""The call router the pages import in Pyodide as ``onyx_api``."""

Runner = Callable[[Sequence[str], Path], 'subprocess.CompletedProcess[str]']


def run(command: Sequence[str], cwd: Path) -> 'subprocess.CompletedProcess[str]':
    """Run ``command`` in ``cwd``, capturing its text output."""
    return subprocess.run(list(command), cwd=cwd, capture_output=True, text=True, check=False)


def installed_version() -> Optional[str]:
    """The onyx-calibration version this Python imports, or None when it is not installed."""
    try:
        return metadata.version(DISTRIBUTION)
    except metadata.PackageNotFoundError:
        return None


class OnyxWheel:
    """The wheel folder ``folder`` (``web/vendor/onyx``)."""

    def __init__(self, folder: Path, runner: Runner = run, router: Path = ROUTER) -> None:
        """Manage ``folder``; ``runner`` executes onyx's wheel builder; ``router`` is published with the wheel."""
        self.folder, self.runner, self.router = Path(folder), runner, Path(router)

    def build(self, onyx: Path) -> Path:
        """Build the wheel of the onyx checkout ``onyx`` into the folder; RuntimeError when that fails."""
        self.folder.mkdir(parents=True, exist_ok=True)
        result = self.runner([sys.executable, '-m', 'distribution', '--out', str(self.folder.resolve())], Path(onyx))
        lines = result.stdout.strip().splitlines()
        if result.returncode != 0 or not lines:
            raise RuntimeError(f'onyx could not build its wheel: {result.stderr.strip() or result.stdout.strip()}')
        return self.publish(Path(lines[-1]))

    def copy(self, wheel: Path) -> Path:
        """Copy an already built ``wheel`` into the folder."""
        self.folder.mkdir(parents=True, exist_ok=True)
        target = self.folder / Path(wheel).name
        if Path(wheel).resolve() != target.resolve():
            shutil.copy2(wheel, target)
        return self.publish(target)

    def publish(self, wheel: Path) -> Path:
        """Remove other wheels, copy the router and write the manifest naming ``wheel`` and the router."""
        for old in self.folder.glob('*.whl'):
            if old.name != wheel.name:
                old.unlink()
        shutil.copy2(self.router, self.folder / self.router.name)
        version = wheel.name.split('-')[1]
        manifest = {'wheel': wheel.name, 'version': version, 'api': self.router.name}
        (self.folder / MANIFEST).write_text(json.dumps(manifest) + '\n')
        return wheel

    def served_version(self) -> Optional[str]:
        """The version named by the manifest, or None without one."""
        try:
            return json.loads((self.folder / MANIFEST).read_text())['version']
        except (OSError, ValueError, KeyError):
            return None

    def version_warning(self, installed: Optional[str] = None) -> Optional[str]:
        """Why the served wheel does not match this server's onyx, or None when they match."""
        served, installed = self.served_version(), installed or installed_version()
        if served is None:
            return 'The browser onyx wheel is missing: run "python -m browser_setup" (see the README).'
        if installed is not None and served != installed:
            return (f'The browser loads onyx {served} but this server imports onyx {installed}: '
                    'run "python -m browser_setup" again.')
        return None
