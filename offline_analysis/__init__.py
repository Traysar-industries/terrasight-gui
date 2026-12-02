"""The JSON endpoints behind the dashboard's Calibration and Offline Data views.

Only ``web_api`` lives here: it validates requests, calls onyx (the
onyx-calibration package: ``scans.views``, ``calibration``, ``navigation``)
for every load, crop, fit and apply, and writes the replies. No analysis is
done in this project; it belongs in terrasight-simulations-and-algorithms.
"""
