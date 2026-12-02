"""Tests of browser_api/onyx_api.py: named calls with JSON arguments, error replies and caches.

They run where the onyx packages import (the dev .venv's editable onyx); elsewhere they skip.
"""
import importlib.util
import json
import unittest
from typing import Any

ONYX = importlib.util.find_spec('instruments') is not None and importlib.util.find_spec('numpy') is not None
IDENTITY = json.dumps({'format': 'onyx-vector-calibration/1', 'method': 'ellipsoid', 'offset_t': [0, 0, 0],
                       'correction': [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 'reference_magnitude_t': 5e-5,
                       'sample_count': 10, 'residual_rms_t': 0.0, 'output_frame': 'imu_body_forward_right_down',
                       'earth_field_enu_t': None})
CHANNEL = {'latest': {'t': 1.0, 'waveform_V': [0.01], 'ac_rms_V': 0.01}, 'history': [],
           'spectrum': {'frequency_Hz': [0, 50], 'asd_V_sqrtHz': [0, 0], 'band_rms_V': 0.004, 'peak_Hz': None}}


def call(api: Any, name: str, **arguments: Any) -> dict[str, Any]:
    """``api.call`` with keyword arguments sent as JSON."""
    return api.call(name, json.dumps(arguments))


@unittest.skipUnless(ONYX, 'needs numpy and the onyx packages')
class CallTests(unittest.TestCase):
    """Dispatch by name; bad inputs become error replies."""

    def setUp(self) -> None:
        """A fresh API."""
        from browser_api.onyx_api import BrowserApi
        self.api = BrowserApi()

    def test_unknown_and_private_names(self) -> None:
        for name in ('nope', '_calibration', 'call'):
            self.assertIn('unknown onyx call', self.api.call(name)['error'])

    def test_errors_are_replies(self) -> None:
        self.assertIn('not a onyx-vector-calibration/1', call(self.api, 'calibration_summary', text='{}')['error'])
        self.assertIn('error', call(self.api, 'ap230_microtesla'))  # missing argument: TypeError

    def test_bad_mc95a_inputs_are_replies_not_crashes(self) -> None:
        cases = {'cleared gain': dict(channel=CHANNEL, sample_rate_hz=1000, gain=0),
                 'zero rate': dict(channel=CHANNEL, sample_rate_hz=0, gain=10),
                 'channel not an object': dict(channel=[1, 2], sample_rate_hz=1000, gain=10)}
        for case, arguments in cases.items():
            with self.subTest(case):
                self.assertIn('error', call(self.api, 'mc95a_channel_view', **arguments))

    def test_arithmetic_and_attribute_errors_are_replies(self) -> None:
        from browser_api.onyx_api import REPLIED_ERRORS
        self.assertTrue(issubclass(ZeroDivisionError, REPLIED_ERRORS))
        self.assertTrue(issubclass(AttributeError, REPLIED_ERRORS))
        self.api.ap230_microtesla = lambda rows: 1 / 0  # type: ignore[method-assign]
        self.assertEqual(call(self.api, 'ap230_microtesla', rows=[])['error'], 'division by zero')

    def test_live_calls(self) -> None:
        self.assertEqual(call(self.api, 'ap230_microtesla', rows=[[1, 0.3, -0.4, 0]])['ok'], [[1, 30, -40, 0, 50]])
        view = call(self.api, 'mc95a_channel_view', channel=CHANNEL, sample_rate_hz=1000, gain=10, sensitivity=2)['ok']
        self.assertAlmostEqual(view['wave'][0][1], 1000.0)
        self.assertAlmostEqual(view['values']['field_nT'], 20.0)

    def test_live_calibration_and_cache(self) -> None:
        from browser_api.onyx_api import CACHED_CALIBRATIONS
        self.assertEqual(call(self.api, 'calibration_summary', text=IDENTITY)['ok']['method'], 'ellipsoid')
        result = call(self.api, 'calibrate_live', text=IDENTITY, fields=[[0.1, 0.2, 0.3], None], unit='gauss')['ok']
        self.assertEqual([round(v) for v in result[0]['enu']], [20000, 10000, -30000])
        self.assertIsNone(result[1])
        for k in range(CACHED_CALIBRATIONS + 1):
            call(self.api, 'calibration_summary', text=IDENTITY.replace('10,', f'{11 + k},'))
        self.assertEqual(len(self.api.calibrations), CACHED_CALIBRATIONS)

    def test_recording_document(self) -> None:
        text = call(self.api, 'recording_document', sensor='ap230', started_ms=0,
                    samples=[{'time': 1.0, 'sequence': 1, 'magnetic_x_gauss': 0.1, 'magnetic_y_gauss': 0.0,
                              'magnetic_z_gauss': 0.0}])['ok']
        self.assertEqual(json.loads(text)['samples'][0]['magnetic_x_gauss'], 0.1)

    def test_offline_series(self) -> None:
        self.assertEqual(call(self.api, 'offline_register', key='m', sensor='magnetic', labels=['x', 'y', 'z'],
                              field=[[3, 4, 0], [0, 0, 1]])['ok'], 2)
        self.assertEqual([round(v) for v in call(self.api, 'offline_magnitude', key='m')['ok']['traces']['|B|']],
                         [5, 1])
        self.assertEqual(len(call(self.api, 'offline_axes', key='m', theta_deg=10, phi_deg=0)['ok']), 3)
        self.assertIn("'gone'", call(self.api, 'offline_magnitude', key='gone')['error'])

    def test_sample_count_covers_every_kind_of_series(self) -> None:
        scalar = [{'title': 'MC95A S1 AC field RMS', 'unit': 'nT RMS', 'values': [1.0] * 1000}]
        self.assertEqual(call(self.api, 'offline_register', key='s', sensor='electromagnetic', labels=['S1'],
                              scalar=scalar)['ok'], 1000)
        self.assertEqual(call(self.api, 'offline_register', key='p', sensor='electromagnetic', labels=['E', 'N', 'U'],
                              real=[[1, 0, 0]] * 3, imag=[[0, 1, 0]] * 3)['ok'], 3)
        self.assertEqual(call(self.api, 'offline_register', key='e', sensor='electromagnetic', labels=['S1'],
                              scalar=[])['ok'], 0)

    def test_electromagnetic_series_without_imag_is_an_error_reply(self) -> None:
        call(self.api, 'offline_register', key='r', sensor='electromagnetic', labels=['E', 'N', 'U'], real=[[1, 0, 0]])
        self.assertIn('real and imag', call(self.api, 'offline_magnitude', key='r')['error'])


if __name__ == '__main__':
    unittest.main()
