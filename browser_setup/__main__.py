"""``python -m browser_setup``: put Pyodide and the onyx wheel under ``web/vendor`` for the pages.

The wheel is the one onyx published in its GitHub release with the highest
version, downloaded with the GitHub CLI (``gh auth login`` first). ``--wheel FILE``
uses a wheel file instead (no internet, or an onyx change not yet released).
``--skip-pyodide`` keeps an existing runtime. Restart the dashboard or preview
afterwards: servers index ``web/`` when they start.
"""
from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path
from typing import Optional, Sequence

from browser_setup.onyx_release import OnyxRelease
from browser_setup.onyx_wheel import OnyxWheel
from browser_setup.pyodide_vendor import VERSION, PyodideVendor
from dashboard.web_assets import WEB

VENDOR = WEB / 'vendor'


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    """The command line options."""
    parser = argparse.ArgumentParser(prog='python -m browser_setup', description=__doc__)
    parser.add_argument('--wheel', type=Path, help='an onyx_calibration wheel file instead of the newest GitHub release')
    parser.add_argument('--skip-pyodide', action='store_true', help='keep the Pyodide runtime already in place')
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None, vendor: Path = VENDOR, release: Optional[OnyxRelease] = None) -> int:
    """Install the runtime and the wheel (``--wheel``, else ``release``'s newest); 1 with the reason on failure."""
    args = parse_args(argv)
    try:
        if not args.skip_pyodide:
            PyodideVendor(vendor / 'pyodide').install()
            print(f'Pyodide {VERSION} and numpy: {vendor / "pyodide"}')
        wheels = OnyxWheel(vendor / 'onyx')
        if args.wheel:
            wheel = wheels.copy(args.wheel)
        else:
            with tempfile.TemporaryDirectory() as folder:
                wheel = wheels.copy((release or OnyxRelease()).download(Path(folder)))
        print(f'onyx wheel: {wheel}')
    except (OSError, RuntimeError, ValueError) as error:
        print(f'error: {error}', file=sys.stderr)
        return 1
    print('Restart the dashboard or preview so it serves the new files.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
