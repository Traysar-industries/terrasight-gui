"""Tests of browser_setup/onyx_release.py: picking the highest onyx release and downloading its wheel.

A fake ``gh`` answers ``release list`` with canned tags and ``release download``
by writing the wheel into the ``--dir`` folder; no network is used.
"""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from browser_setup.onyx_release import REPOSITORY, OnyxRelease

WHEEL = 'onyx_calibration-0.10.0-py3-none-any.whl'


class FakeGh:
    """Records the gh commands; ``release list`` returns ``tags``, ``release download`` writes ``wheels``."""

    def __init__(self, tags, wheels=(WHEEL,), returncode=0, stderr=''):
        """Answer with ``tags`` and ``wheels``; a non-zero ``returncode`` fails every command."""
        self.tags, self.wheels, self.returncode, self.stderr = tags, wheels, returncode, stderr
        self.commands: list[list[str]] = []

    def __call__(self, command):
        """Run one fake gh ``command``."""
        self.commands.append(list(command))
        stdout = ''
        if self.returncode == 0 and command[1:3] == ['release', 'list']:
            stdout = json.dumps([{'tagName': tag} for tag in self.tags])
        elif self.returncode == 0:
            folder = Path(command[command.index('--dir') + 1])
            for name in self.wheels:
                (folder / name).write_bytes(b'wheel')
        return subprocess.CompletedProcess(command, self.returncode, stdout, self.stderr)


class LatestTagTests(unittest.TestCase):
    """latest_tag compares versions as numbers and ignores other tags."""

    def test_highest_version_wins_over_list_order_and_text_order(self):
        gh = FakeGh(['v0.9.0', 'v0.10.0', 'v0.2.5', 'nightly'])
        self.assertEqual(OnyxRelease(runner=gh).latest_tag(), 'v0.10.0')
        command = gh.commands[0]
        self.assertEqual(command[1:3], ['release', 'list'])
        self.assertIn('--exclude-drafts', command)
        self.assertEqual(command[-2:], ['--repo', REPOSITORY])

    def test_no_release(self):
        with self.assertRaisesRegex(RuntimeError, 'no vX.Y.Z release yet'):
            OnyxRelease(runner=FakeGh(['nightly'])).latest_tag()

    def test_gh_failure_carries_its_message(self):
        gh = FakeGh([], returncode=1, stderr='To get started with GitHub CLI, please run:  gh auth login')
        with self.assertRaisesRegex(RuntimeError, 'gh release list failed: .*gh auth login'):
            OnyxRelease(runner=gh).latest_tag()

    def test_missing_gh_says_what_to_do(self):
        def missing(command):
            raise FileNotFoundError(command[0])
        with self.assertRaisesRegex(RuntimeError, 'GitHub CLI .* not installed.*--wheel FILE'):
            OnyxRelease(runner=missing).latest_tag()


class DownloadTests(unittest.TestCase):
    """download fetches the wheel of the highest release into a folder."""

    def setUp(self):
        """A temporary download folder."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def test_downloads_the_wheel_of_the_highest_release(self):
        gh = FakeGh(['v0.9.0', 'v0.10.0'])
        wheel = OnyxRelease(runner=gh).download(self.folder)
        self.assertEqual(wheel, self.folder / WHEEL)
        command = gh.commands[1]
        self.assertEqual(command[1:4], ['release', 'download', 'v0.10.0'])
        self.assertEqual(command[command.index('--pattern') + 1], '*.whl')

    def test_a_release_without_exactly_one_wheel_is_refused(self):
        for wheels in ((), (WHEEL, 'onyx_calibration-0.10.0-py3-none-other.whl')):
            with self.subTest(wheels=wheels), tempfile.TemporaryDirectory() as folder:
                with self.assertRaisesRegex(RuntimeError, 'exactly one wheel'):
                    OnyxRelease(runner=FakeGh(['v0.10.0'], wheels)).download(Path(folder))


if __name__ == '__main__':
    unittest.main()
