"""The newest onyx-calibration wheel published on GitHub Releases, fetched with the GitHub CLI.

onyx builds and publishes its own wheel: its ``publish-wheel`` CI job creates
release ``v<VERSION>`` with the ``.whl`` on every push to main. This project
never builds onyx; ``OnyxRelease.download`` lists the releases of the onyx
repository with ``gh``, takes the highest ``vX.Y.Z`` version (not the newest
date) and downloads its wheel. The repository is private, so ``gh`` must be
installed and logged in (``gh auth login``) on the machine that runs setup.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Callable, Sequence

REPOSITORY = 'Traysar-industries/terrasight-simulations-and-algorithms'
TAG = re.compile(r'v(\d+)\.(\d+)\.(\d+)')

Runner = Callable[[Sequence[str]], 'subprocess.CompletedProcess[str]']


def run(command: Sequence[str]) -> 'subprocess.CompletedProcess[str]':
    """Run ``command``, capturing its text output."""
    return subprocess.run(list(command), capture_output=True, text=True, check=False)


class OnyxRelease:
    """The onyx wheels released in ``repository``, read through ``gh`` run by ``runner``."""

    def __init__(self, repository: str = REPOSITORY, runner: Runner = run) -> None:
        """Read ``repository`` (``owner/name``); ``runner`` executes the gh commands."""
        self.repository, self.runner = repository, runner

    def gh(self, *arguments: str) -> str:
        """The output of ``gh <arguments> --repo <repository>``; RuntimeError when gh is missing or fails."""
        command = [shutil.which('gh') or 'gh', *arguments, '--repo', self.repository]
        try:
            result = self.runner(command)
        except FileNotFoundError:
            raise RuntimeError('the GitHub CLI (gh) is not installed: install it, run "gh auth login", '
                               'or pass --wheel FILE') from None
        if result.returncode != 0:
            raise RuntimeError(f'gh {arguments[0]} {arguments[1]} failed: '
                               f'{result.stderr.strip() or result.stdout.strip()}')
        return result.stdout

    def latest_tag(self) -> str:
        """The release tag with the highest ``vX.Y.Z`` version; RuntimeError when there is none."""
        releases = json.loads(self.gh('release', 'list', '--exclude-drafts', '--exclude-pre-releases',
                                      '--limit', '1000', '--json', 'tagName'))
        versions = {tuple(int(part) for part in match.groups()): release['tagName'] for release in releases
                    if (match := TAG.fullmatch(release['tagName']))}
        if not versions:
            raise RuntimeError(f'{self.repository} has no vX.Y.Z release yet')
        return versions[max(versions)]

    def download(self, folder: Path) -> Path:
        """Download the wheel of ``latest_tag`` into ``folder`` and return its path."""
        tag = self.latest_tag()
        self.gh('release', 'download', tag, '--pattern', '*.whl', '--dir', str(folder), '--clobber')
        wheels = sorted(Path(folder).glob('*.whl'))
        if len(wheels) != 1:
            raise RuntimeError(f'release {tag} should hold exactly one wheel, found {len(wheels)}')
        return wheels[0]
