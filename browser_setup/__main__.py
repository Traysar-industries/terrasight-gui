"""``python -m browser_setup``: put Pyodide and the onyx wheel under ``web/vendor`` for the pages.

``--onyx DIR`` builds the wheel from a terrasight-simulations-and-algorithms checkout (default:
the sibling ``../terrasight-simulations-and-algorithms``); ``--wheel FILE`` uses an already built
wheel instead (on the Pi). ``--skip-pyodide`` keeps an existing runtime. Restart
the dashboard or preview afterwards: servers index ``web/`` when they start.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Optional, Sequence

from browser_setup.onyx_wheel import OnyxWheel
from browser_setup.pyodide_vendor import VERSION, PyodideVendor
from dashboard.web_assets import WEB

VENDOR = WEB / 'vendor'
DEFAULT_ONYX = WEB.parent.parent / 'terrasight-simulations-and-algorithms'


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    """The command line options."""
    parser = argparse.ArgumentParser(prog='python -m browser_setup', description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--onyx', type=Path, default=DEFAULT_ONYX, help='terrasight-simulations-and-algorithms checkout to build from')
    source.add_argument('--wheel', type=Path, help='an already built onyx_calibration wheel')
    parser.add_argument('--skip-pyodide', action='store_true', help='keep the Pyodide runtime already in place')
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None, vendor: Path = VENDOR) -> int:
    """Install the runtime and the wheel; print what was done; 1 with the reason on failure."""
    args = parse_args(argv)
    try:
        if not args.skip_pyodide:
            PyodideVendor(vendor / 'pyodide').install()
            print(f'Pyodide {VERSION} and numpy: {vendor / "pyodide"}')
        wheels = OnyxWheel(vendor / 'onyx')
        wheel = wheels.copy(args.wheel) if args.wheel else wheels.build(args.onyx)
        print(f'onyx wheel: {wheel}')
    except (OSError, RuntimeError, ValueError) as error:
        print(f'error: {error}', file=sys.stderr)
        return 1
    print('Restart the dashboard or preview so it serves the new files.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
