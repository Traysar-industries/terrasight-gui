"""Set up what the browser pages need to run onyx: the Pyodide runtime and the onyx wheel.

``python -m browser_setup`` downloads the pinned Pyodide (``pyodide_vendor``)
and builds or copies the onyx-calibration wheel (``onyx_wheel``) into the
git-ignored ``web/vendor``. No analysis lives here: the pages call onyx.
"""
