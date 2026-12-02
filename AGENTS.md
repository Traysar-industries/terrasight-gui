# Project conventions

terrasight-gui is a **display wrapper**: it acquires sensor data on the Pi, serves it and draws it. All logic lives in terrasight-simulations-and-algorithms (the onyx-calibration package), and this project calls it. Keep every change a display-wrapper change.

## What lives where

This project holds:

- **Hardware I/O** on the Pi (`sensors/`): opening ports and HATs, framing, checksums, raw byte dumps, Pi health. Readings stay in the sensor's units (VN-100 and AP230 gauss, MC95A volts).
- **Endpoints** (`dashboard/`, `offline_analysis/web_api/`): validate the request, call onyx, write the reply.
- **Pages** (`web/`): layout, plots, axis ranges, pose/camera geometry, user settings in browser storage.

onyx holds everything that computes on data or defines a file: unit conversions, statistics, spectra, detection, calibration (fit and apply), attitude, IMU association, reading and writing scans, recordings and captures, cropping, channel detection.

## Adding logic

1. Write it in terrasight-simulations-and-algorithms, with its tests, following that repo's AGENTS.md.
2. Call it from here:
   - Pi or server code imports the onyx module.
   - A page adds a named call to this project's router `browser_api/onyx_api.py` (it only forwards to the onyx function, with a test in `tests/unit/browser_api/`) and uses `window.Onyx.call` / `Onyx.tryCall` (`web/onyx/onyx-runtime.js`), showing raw values while onyx is not ready. The router imports only onyx; it runs in Pyodide as the module `onyx_api`.
3. Install onyx's wheel and republish the router with `python -m browser_setup --skip-pyodide`, then restart the dashboard or preview (servers index `web/` at start). This project never builds onyx: setup takes the highest release, which onyx's CI publishes on every push to its main. To try an unreleased onyx change, build its wheel in the onyx repo (`py -m distribution --out dist`) and pass `--wheel FILE`.
4. Test here what this project does: what it sends to onyx and what it shows. Page tests use `tests/browser/onyx_stub.cjs` with canned replies; the math is tested in onyx.

Done when the diff in this repo adds no computation on data and every new onyx call has an onyx test and a page or endpoint test here.

Setup, test and coverage commands: README, sections "Where the Logic Lives: onyx" and "Test".
