"""Endpoints that fit and apply a magnetic calibration with onyx, and the onyx status.

All the work is onyx's: ``calibration.magnetic_calibrator`` fits,
``calibration.calibration_document`` writes and parses the JSON and
``scans.views`` loads, applies and describes. onyx (numpy, scipy, Python
3.12+) is imported only when a request arrives; ``support`` tells the router
whether it can run, so the dashboard starts without it.
"""
from __future__ import annotations

import sys
from typing import TYPE_CHECKING, Any

from offline_analysis.web_api.reply import Reply
from offline_analysis.web_api.request_fields import RequestFields

if TYPE_CHECKING:
    from scans import MagneticScan

MISSING_ONYX = ('The Calibration and Offline Data views need the onyx-calibration package (numpy, scipy, '
                'Python 3.12+) in the Python that runs this server. Install it as described in the README, '
                '"Calibration and Offline Data".')


class CalibrationEndpoints:
    """GET /api/calibration/status; POST fit, fit-file, apply and /api/offline/calibrate."""

    @staticmethod
    def support() -> tuple[bool, str | None]:
        """(True, None) when onyx's scan views and calibration import, else (False, reason)."""
        try:
            import scans.views.calibrated_output  # noqa: F401  (onyx calibration + scans)
            import scans.views.viewer_data  # noqa: F401  (onyx scans + navigation)
        except (ImportError, SyntaxError) as error:
            return False, f'{MISSING_ONYX} ({type(error).__name__}: {error})'
        return True, None

    @staticmethod
    def defaults() -> dict[str, Any]:
        """onyx's default reference |B| (nT), methods and mountings; empty without onyx."""
        try:
            from calibration.magnetic_calibrator import DEFAULT_REFERENCE_NT, METHODS, MOUNTING_NAMES
        except (ImportError, SyntaxError):
            return dict(default_reference_nt=None, methods=[], mountings=[])
        return dict(default_reference_nt=DEFAULT_REFERENCE_NT, methods=list(METHODS), mountings=list(MOUNTING_NAMES))

    @classmethod
    def status(cls) -> Reply:
        """Whether the onyx analysis is available, why not, and the fitting defaults."""
        available, reason = cls.support()
        return Reply(200, dict(available=available, reason=reason, python=sys.version.split()[0], **cls.defaults()))

    @classmethod
    def fit(cls, fields: RequestFields) -> Reply:
        """Fit the cropped window and selected channels with the requested ``method``."""
        from scans.views.scan_loader import ScanLoader
        return cls._fit(ScanLoader.magnetic(fields.cropped()), fields, str(fields.get('method', 'auto')))

    @classmethod
    def fit_file(cls, fields: RequestFields) -> Reply:
        """Fit every row of an imported calibration file; its columns choose the method (``auto``).

        ``file_rows`` counts the rows before incomplete ones are skipped.
        """
        scan = fields.magnetic()
        reply = cls._fit(scan, fields, 'auto')
        reply.body['file_rows'] = scan.rows
        return reply

    @staticmethod
    def _fit(scan: MagneticScan, fields: RequestFields, method: str) -> Reply:
        """Fit ``scan`` with ``method`` and the request's reference |B| (nT) and mounting."""
        from calibration.calibration_document import CalibrationDocument
        from calibration.magnetic_calibrator import DEFAULT_REFERENCE_NT, MagneticCalibrator
        from scans.views.attitude_record import AttitudeRecord
        from scans.views.calibrated_output import fit_summary
        calibrator = MagneticCalibrator(method, fields.number('reference_nt', DEFAULT_REFERENCE_NT),
                                        str(fields.get('mounting', 'enu')))
        calibration = calibrator.fit(scan)
        text = CalibrationDocument.text(calibration, AttitudeRecord.of_fitted_rows(scan, calibration))
        return Reply(200, dict(calibration_json=text, summary=fit_summary(calibration, scan)))

    @staticmethod
    def apply(fields: RequestFields) -> Reply:
        """Calibrate every row of the file with the given calibration JSON text."""
        from calibration.calibration_document import CalibrationDocument
        from scans.views.calibrated_output import CalibratedOutput
        output = CalibratedOutput(fields.magnetic(), CalibrationDocument.parse(fields.text('calibration')))
        return Reply(200, dict(csv=output.csv(), summary=output.summary()))

    @staticmethod
    def offline_calibrate(fields: RequestFields) -> Reply:
        """Calibrate the Offline Data view's magnetic file; report the calibration's angles."""
        from scans.views.calibrated_output import offline_calibration
        calibration = fields.text('calibration')
        return Reply(200, dict(source=fields.text('name'), **offline_calibration(calibration, fields.magnetic())))
