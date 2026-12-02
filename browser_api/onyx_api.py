"""What a web page runs from onyx under Pyodide: named calls with JSON arguments.

A page loads the onyx-calibration wheel and this module in Pyodide and calls
``API.call(name, arguments_json)``. Every call returns ``{'ok': value}`` or
``{'error': message}`` for a bad input (ValueError, KeyError, TypeError,
ArithmeticError or AttributeError raised by onyx), so the page shows the
reason instead of crashing. Values are plain Python data or 1-D numpy float
arrays (typed arrays in JavaScript). The calls only route to onyx:
``instruments`` for sensor units and recordings,
``calibration.live_calibration`` for live calibration and
``scans.views.axis_frame`` for the offline graphs, whose series are registered
once per file and then redrawn for each axis frame. The module imports only
onyx, so it runs as the top-level module ``onyx_api`` in the browser.
"""

from __future__ import annotations

import json
from typing import Any, Optional, Sequence

from calibration.live_calibration import LiveCalibration
from instruments.ap230 import rows_microtesla
from instruments.mc95a_view import Mc95aChannelView
from instruments.telemetry_recording import TelemetryRecording
from scans.views.axis_frame import AxisFrame, SensorGraphs

CACHED_CALIBRATIONS = 4
REPLIED_ERRORS = (ValueError, KeyError, TypeError, ArithmeticError, AttributeError)
"""Errors of a bad input that become ``{'error': ...}`` replies; any other error is a bug and propagates."""


class BrowserApi:
    """The named calls, with a small cache of parsed calibrations and registered offline series."""

    def __init__(self) -> None:
        """Start with no cached calibration or series."""
        self.calibrations: dict[str, LiveCalibration] = {}
        self.series: dict[str, SensorGraphs] = {}

    def call(self, name: str, arguments_json: str = '{}') -> dict[str, Any]:
        """Run the call ``name`` with the JSON object ``arguments_json`` as keyword arguments."""
        method = getattr(self, name, None) if not name.startswith('_') and name != 'call' else None
        if method is None:
            return {'error': f'unknown onyx call {name!r}'}
        try:
            return {'ok': method(**json.loads(arguments_json))}
        except REPLIED_ERRORS as error:
            return {'error': str(error) or type(error).__name__}

    def ap230_microtesla(self, rows: Sequence[Sequence[float]]) -> list[list[float]]:
        """AP230 rows ``[t, x, y, z]`` in gauss as ``[t, x, y, z, |B|]`` in µT."""
        return rows_microtesla(rows)

    def mc95a_channel_view(self, channel: dict[str, Any], sample_rate_hz: float, gain: float,
                           sensitivity: Optional[float] = None, window_s: float = 60.0, min_hz: float = 0.0,
                           max_hz: float = 3000.0) -> dict[str, Any]:
        """Plot points, spectral peaks and headline values of one MC95A channel."""
        return Mc95aChannelView(channel, sample_rate_hz, gain, sensitivity).series(window_s, min_hz, max_hz)

    def calibration_summary(self, text: str) -> dict[str, Any]:
        """Method, fitted row count and reference |B| of a calibration document."""
        return self._calibration(text).describe()

    def calibrate_live(self, text: str, fields: Sequence[Any], unit: str,
                       attitudes: Optional[Sequence[Any]] = None) -> list[Optional[dict[str, Any]]]:
        """East/north/up nT and |B| of every live reading (None where a value is missing)."""
        return self._calibration(text).enu_nt(fields, unit, attitudes)

    def recording_document(self, **recording: Any) -> str:
        """The downloadable JSON text of a recording made from received telemetry."""
        return json.dumps(TelemetryRecording(**recording).document(), allow_nan=False)

    def offline_register(self, key: str, sensor: str, labels: Sequence[str], **vectors: Any) -> int:
        """Keep one sensor's series under ``key`` for the graph calls; return its sample count."""
        self.series[key] = SensorGraphs(sensor, labels, **vectors)
        return self.series[key].sample_count

    def offline_magnitude(self, key: str) -> dict[str, Any]:
        """The |B| graph of the series ``key``."""
        return self.series[key].magnitude()

    def offline_axes(self, key: str, theta_deg: float = 0.0, phi_deg: float = 0.0) -> list[dict[str, Any]]:
        """The per-axis graphs of the series ``key`` in the frame rotated by theta and phi."""
        return self.series[key].per_axis(AxisFrame(theta_deg, phi_deg))

    def _calibration(self, text: str) -> LiveCalibration:
        """The parsed calibration of ``text``, from the cache when it was parsed recently."""
        if text not in self.calibrations:
            if len(self.calibrations) >= CACHED_CALIBRATIONS:
                self.calibrations.pop(next(iter(self.calibrations)))
            self.calibrations[text] = LiveCalibration(text)
        return self.calibrations[text]


API = BrowserApi()
"""The instance a page calls."""
