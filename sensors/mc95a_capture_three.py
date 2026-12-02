"""Five-second raw capture from HAT 0 CH0/CH1 and HAT 1 CH0.

This module only acquires: the raw table and per-channel analysis are onyx's
(``instruments.mc95a_capture``), the CSV is written by onyx's ``CsvScanWriter``
and ``metadata.json`` by ``scans.files.capture_summary.CaptureSummary``.
"""
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import threading
import time

if __name__ == '__main__':  # run by path: make the repository root importable
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from instruments.mc95a_capture import channel_analysis, raw_table  # noqa: E402
from scans.files.capture_summary import CaptureSummary  # noqa: E402
from scans.files.scan_writers import CsvScanWriter  # noqa: E402
from sensors.mc95a import MC95AReader  # noqa: E402

LABELS = ('S1_H0_CH0', 'S2_H0_CH1', 'S3_H1_CH0')
IDENTITY_NOTE = ('S1/S2/S3 identify current physical ports only. Earlier A/B/C identity mapping and the identity '
                 'of the sensor set aside are unconfirmed. Selected sensors are not presumed validated.')
ANALYSIS_NOTE = ('Discard first second for analysis; raw file retains all samples. No field calibration applied. '
                 'Successful completion requires complete blocks without reported overruns.')


class CaptureReader(MC95AReader):
    """The three-input reader that also keeps the first five seconds of raw samples."""

    def __init__(self):
        """Read HAT 0 CH0/CH1 and HAT 1 CH0; nothing is kept yet."""
        super().__init__(third=True)
        self.raw = [[], [], []]
        self.done = threading.Event()
        self.target = None

    def publish(self, channel_values, rate):
        """Keep samples until five seconds per channel are held, then stop the reader."""
        if self.target is None:
            self.target = round(5*rate)
        remaining = self.target-len(self.raw[0])
        for ch in range(3):
            self.raw[ch].extend(channel_values[ch][:remaining])
        super().publish(channel_values, rate)
        if len(self.raw[0]) >= self.target:
            self.done.set()
            self.quit.set()


def acquire(reader):
    """Run ``reader`` until its five seconds are held; RuntimeError on an error or a 15 s timeout."""
    reader.start()
    try:
        deadline = time.monotonic()+15
        while not reader.done.wait(.2):
            if reader.snapshot()['error']:
                raise RuntimeError(reader.snapshot()['error'])
            if time.monotonic() > deadline:
                raise RuntimeError('Three-channel capture timed out')
    finally:
        reader.stop()
    state = reader.snapshot()
    if state['error']:
        raise RuntimeError(state['error'])
    return state


def metadata(reader, state, started, csv_path):
    """The capture's description and onyx's analysis of every channel."""
    rate = state['sample_rate_Hz']
    channels = [{'sensor': 'S'+str(ch+1), 'board_address': address, 'channel': port,
                 **channel_analysis(reader.raw[ch], rate)} for ch, (address, port) in enumerate(reader.inputs)]
    return {'start_utc': started.isoformat(), 'csv': str(csv_path), 'samples_per_channel': reader.target,
            'sample_rate_Hz_per_channel': rate, 'iepe': 0, 'timing': state['timing'],
            'identity_note': IDENTITY_NOTE, 'analysis_note': ANALYSIS_NOTE, 'channels': channels}


def main():
    """Capture five seconds into ~/bench-data/mc95a/three_sensor_<UTC time>/ (raw.csv, metadata.json)."""
    started = datetime.now(timezone.utc)
    reader = CaptureReader()
    print('Recording S1=HAT0 CH0, S2=HAT0 CH1, S3=HAT1 CH0; IEPE OFF', flush=True)
    state = acquire(reader)
    root = Path.home()/'bench-data'/'mc95a'/('three_sensor_'+started.strftime('%Y%m%dT%H%M%S_%fZ'))
    root.mkdir(parents=True)
    csv_path = CsvScanWriter().write(raw_table(reader.raw, state['sample_rate_Hz'], LABELS), root/'raw.csv')
    document = metadata(reader, state, started, csv_path)
    CaptureSummary.write(root/'metadata.json', document)
    print(json.dumps(document, indent=2), flush=True)


if __name__ == '__main__':
    main()
