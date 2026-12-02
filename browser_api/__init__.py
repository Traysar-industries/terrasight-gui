"""The router a page's Pyodide runs to reach onyx (``browser_api/onyx_api.py``).

``python -m browser_setup`` publishes ``onyx_api.py`` beside the onyx wheel and
``web/onyx/onyx-runtime.js`` imports it in the browser as the top-level module
``onyx_api``. It only routes named calls; the logic is onyx's.
"""
