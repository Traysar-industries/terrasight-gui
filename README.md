# Terrasight GUI

A Raspberry Pi bench dashboard with Overview, VN-100, MC95A, AP230, and Connect to Pi views. The live dashboard runs in `dashboard/bench_app.py` on port 8000. A local read-only preview serves the same browser files and forwards telemetry to the Pi. Standalone sensor entry points remain available for bench work.

This project should only contain code related to the GUI of the Terrasight Capsule. This should NOT include any kind of logic, simulations, calibration code, etc. just communicate with that repository to display it in the GUI that is written in this project. 

This is our controller and all the services are in a different repo. 

## Private Tailscale Connection

Connect the Mac and Pi to the same authorized tailnet. Use the Pi's actual Tailscale IPv4 address or MagicDNS name; `mypi.local` is the LAN fallback and does not select Tailscale. Existing tailnet access rules must permit the dashboard port and SSH. See [Tailscale server connections](https://tailscale.com/docs/how-to/set-up-servers).

Copy `connection.example.json` to `connection.local.json` and set `pi_url` to `http://<pi-tailscale-host>:8000` and `ssh_target` to `<pi-user>@<pi-tailscale-host>`. This ignored file stays on the machine using it. Environment variables `TERRASIGHT_PI_URL` and `TERRASIGHT_SSH_TARGET` override the file. Without an SSH target, the connection panel uses the dashboard hostname and the SSH client's configured user. No password, SSH private key, or Tailscale auth key belongs in these settings.

Start the live dashboard in the Pi's existing environment:

```bash
~/venvs/mcc172/bin/python ~/terrasight-gui/dashboard/bench_app.py --third
```

To restrict its listener to the Pi's Tailscale IPv4 interface, add `--host <pi-tailscale-ip>`. Use the direct HTTP URL over Tailscale for live acquisition controls. The current origin checks expect HTTP. HTTPS reverse-proxy controls are not configured by this setup.

On the Mac, start the local view:

```bash
python3 desktop_tools/preview_theme.py
```

Open `http://127.0.0.1:8766/`. `--pi-url http://<pi-tailscale-host>:8000` overrides the configured preview target. This listener remains on loopback, and acquisition commands are blocked. Use the live Pi URL for controls. The Connect to Pi panel and `Connect to Terrasight.command` use local SSH settings; the launcher joins the existing shared tmux session and does not start acquisition. Preview failures show unavailable telemetry.

The repository contains application code and tests. `connection.local.json`, credentials, captures, bench records, generated outputs, and machine-specific SD-card recovery utilities are excluded. Existing local files are preserved. No public hosting or Tailscale Funnel is configured.

## Run on the Pi

Python 3.12 or newer on Raspberry Pi OS (the bench Pi has 3.13.5) with the onyx-calibration wheel installed in the venv that runs the dashboard, `~/venvs/mcc172` (it also holds the MCC172 library). The sensor readers record, convert and analyse with onyx, so the Pi needs it; the wheel brings numpy and scipy, which are not in the system Python. No frontend build is required. The user must have serial-port access (normally membership in `dialout`). Stop other serial readers before starting this application.

Install or update onyx on the Pi (repeat after every onyx change, so the Pi, its pages and the Mac run the same onyx):

```bash
# On your computer: download onyx's newest released wheel (gh auth login first) and copy it to the Pi
gh release download --repo Traysar-industries/terrasight-simulations-and-algorithms --pattern '*.whl' --dir ~/onyx-wheel --clobber
scp ~/onyx-wheel/onyx_calibration-*.whl <pi-user>@<pi-host>:~/

# On the Pi: numpy and scipy come from PyPI as 64-bit ARM wheels, so `uname -m` must print aarch64
uname -m && ~/venvs/mcc172/bin/python --version
~/venvs/mcc172/bin/pip install --upgrade ~/onyx_calibration-*.whl
cd ~/terrasight-gui && ~/venvs/mcc172/bin/python -m browser_setup --wheel ~/onyx_calibration-*.whl
rm ~/onyx_calibration-*.whl   # so the next update copies exactly one wheel
```

`browser_setup` also downloads Pyodide on the Pi; without internet there, copy the Mac's `web/vendor/pyodide/` to the same place on the Pi and add `--skip-pyodide`. Restart the dashboard afterwards; it prints a warning when the pages' onyx and its own differ.

```bash
python3 dashboard/vn100_app.py --device /dev/serial/by-id/usb-FTDI_USB-RS232-WE_AV0LSPFW-if00-port0
```

Open `http://mypi.local:8000` in the computer's browser, or substitute the Pi's IP address. Both devices must have network connectivity to each other; the application is the same over Ethernet or Wi-Fi. It binds to the Pi's network interfaces for this trusted local bench network. It has no login or remote sensor-control endpoints.

Press Ctrl+C in the Pi terminal to stop. The application retries the stable serial path after disconnects. Reloading or closing a browser does not restart the reader. Multiple browser tabs share the same acquisition process.

## First Milestone

- Live values and plots for attitude, magnetic field, acceleration, and angular rate.
- A schematic 3D sensor pose driven by reported yaw/pitch/roll, with sensor XYZ axes and a fixed NED reference. Stale poses are dimmed and labeled as historical. It shows orientation, not position or translation.
- Live, waiting, stale, disconnected, and Pi-unreachable states.
- Start/Stop Recording saves validated samples to CSV on the Pi while the display continues.
- A 60-second browser history, capped at 2,400 samples. The Pi also retains at most 2,400 samples. This is display history, not a lossless recording.
- Serial input is validated before use. No sensor configuration commands are transmitted.

VNYMR fields follow VectorNav UM001, section “Yaw, Pitch, Roll, Magnetic, Acceleration, and Angular Rates”: yaw/pitch/roll in degrees; magnetic XYZ in gauss; acceleration XYZ in m/s²; angular-rate XYZ in rad/s. These are compensated measurements and calculated attitude, not unprocessed internal MEMS readings. [VectorNav manual](https://www.eol.ucar.edu/sites/default/files/files_live/private/VN100manual.pdf).

Timestamps are Pi receive times, not sensor sample timestamps. Several packets can arrive in one serial read, so their receive times may match. A continuous server-sent event connection sends batches up to 20 times per second; acquisition processes every received valid VNYMR packet independently. Drawing follows the browser's animation frames. Plot axes expand for new extremes and stay stable for the session; reloading resets their ranges. Plot gaps mark missing sequences or receive-time gaps over one second. Units and values are passed through without conversion or smoothing.

## Align the View

Place the VN-100 flat with its connector toward you and select **Align View**. The camera moves around the vertical axis to face the connector at the current sensor heading. Live pitch, roll, and subsequent yaw remain visible; the NED compass follows the camera viewpoint. This changes only the browser camera, never sensor configuration, measurements, or plots. **Reset View** restores the default camera. Alignment lasts until page reload and is available only with live attitude data.

## Record CSV on the Pi

Select **Start Recording** while the sensor is live. Select **Stop Recording** to flush and close the file. The GUI shows the full Pi path and row count. Files default to `~/terrasight-bench/captures/vn100-<UTC timestamp>-<unique suffix>.csv` for the bench account; override the directory with `--recording-dir`. Each start creates a new file without overwriting earlier captures.

CSV includes UTC Pi receipt time, receipt milliseconds since Unix epoch, acquisition sequence, and all 12 VNYMR measurements with units in the column names. Every validated sample is recorded, independent of the bounded plot history and browser update rate. These are Pi receipt timestamps, not sensor timestamps. Alignment affects only the camera.

Recording is shared across browser tabs and continues through page reload/closure. Sensor disconnection leaves the recording open, adds no artificial rows, and resumes into the same file after reconnection; sequence and receipt times reveal gaps. Stop remains available during a sensor gap. If the Pi is unreachable, the browser marks recording status unknown. File errors stop recording and are displayed while live acquisition continues. Output is flushed every half second, synced to disk on Stop, and closed on normal application shutdown; abrupt power loss can lose recent buffered data. Repeated start/stop commands are safe and do not create duplicate active files.

## Where the Logic Lives: onyx

This project only displays data and serves it. Every algorithm, unit conversion, calibration and file format lives in terrasight-simulations-and-algorithms (the onyx-calibration package), and this project calls it:

- **On the Pi**, the readers use onyx for MC95A block statistics and spectra (`instruments.mc95a`, `instruments.mc95a_spectrum`), for the capture analysis and files (`instruments.mc95a_capture`, `scans.files.capture_summary`) and for the VN-100 and AP230 recordings (`scans.files.scan_recorder.ScanRecorder` with `instruments.vn100` and `instruments.ap230`). The AP230 is kept and recorded in gauss as received.
- **On the server**, the Calibration and Offline Data endpoints (`offline_analysis/web_api/`) only validate requests and call onyx (`scans.views`, `calibration`, `navigation`).
- **In the browser**, `web/onyx/onyx-runtime.js` loads onyx under Pyodide and the pages call it through this project's router `browser_api/onyx_api.py` (published beside the wheel by `python -m browser_setup`): AP230 gauss to µT, the MC95A gain/sensitivity view and spectral peaks (`instruments.mc95a_view`), live calibration (`calibration.live_calibration`), the recording file (`instruments.telemetry_recording`) and the Offline Data graphs (`scans.views.axis_frame`). Until onyx has loaded, or if it fails, the pages show raw values (V, gauss) with a banner saying so.

Set up the browser runtime once per checkout, and again after onyx changes; then restart the dashboard or preview, which index `web/` at start:

```bash
.venv/bin/python -m browser_setup                 # Pyodide 314.0.8 + numpy (hash-checked) and onyx's highest GitHub release wheel (needs gh, logged in)
.venv/bin/python -m browser_setup --wheel FILE    # a wheel file instead: the Pi offline, or an unreleased onyx change
```

The files go to the git-ignored `web/vendor/` (about 16 MB; the browser caches them for a day). The dashboard and preview print a warning when the served wheel's version differs from the onyx the server imports.

## Code Organization

### Download AP230 or MC95A with IMU

In either instrument tab, use **Start Recording**, **Stop Recording**, then **Download Recording**. This works in the local preview as well as the live dashboard. Keep the website open; changing instrument tabs is supported. The JSON includes sensor rows and all received VN-100 groups in `imu_samples`. AP230 rows keep raw XYZ in gauss as received; onyx builds the file when you download it (`instruments.telemetry_recording`), associating the nearest IMU receipt within 250 ms, so downloading needs onyx to have loaded in the page. Missing IMU stays blank. Start VN-100 acquisition to include IMU data.

MC95A downloads additionally retain received raw ADC voltage blocks in `waveforms`, sample rate, board/channel labels, gain, sensitivity and nominal 50–1,000 Hz RMS field estimates. These are browser-received data, with possible missed blocks, rather than lossless Pi recordings. A size limit stops recording before memory grows indefinitely; download before starting another. IMU association for MC95A uses an approximate browser/ADC clock offset, not hardware synchronization.

Open AP230 JSON with **Open Magnetic…** in Offline Data or **Open Scan…** in Calibration. Open MC95A JSON with **Open Electromagnetic…** for independent port RMS and raw ADC plots, or **Open Scan…**, sensor **Electromagnetic**, to inspect/crop its summary channels and IMU. CSV summary crops reopen in Offline Data. MC95A S1/S2/S3 are port labels, not known vector axes: phase, vector rotation and magnetic vector calibration are unavailable for these recordings. Raw blocks remain in the original JSON; CSV crops contain only selected summary/IMU rows. Existing phasor-file workflows are unchanged.

| Folder | Responsibility |
| --- | --- |
| `sensors/` | Runs on the Pi and owns the hardware. `vn100.py`: serial connection, framing, checksum validation, decoding, retry, bounded measurement store and CSV recording (onyx `ScanRecorder`). `ap230.py` and `mc95a.py`: the other readers (MC95A statistics and spectra by onyx); `ap230_serial.py`: the AP230 row format and port setup. `ap230_capture.py` (+ `ap230_capture_session.py`) and `mc95a_capture_three.py`: standalone finite captures, written with onyx |
| `dashboard/` | HTTP servers. `bench_app.py`: the unified dashboard's entry point; `bench_handler.py`: its pages, telemetry and controls; `vn100_control.py`: its VN-100 start/stop. `vn100_app.py` and `mc95a_app.py`: the single-sensor servers it builds on. `connection.py`: local Pi connection settings. `pi_health.py`: Pi temperature and throttling. `web_assets.py`: finds a page file by name anywhere under `web/` |
| `offline_analysis/` | `web_api/`: the JSON endpoints of the Calibration and Offline Data views (`router.py`, `scan_endpoints.py`, `calibration_endpoints.py`, `request_fields.py`, `reply.py`). They validate the request and call onyx (`scans.views`, `calibration`, `navigation`), imported only per request |
| `browser_setup/` | `python -m browser_setup`: downloads the pinned Pyodide runtime and numpy (`pyodide_vendor.py`) and the onyx wheel of its highest GitHub release (`onyx_release.py`, via `gh`) or a given file, with its manifest (`onyx_wheel.py`) into the git-ignored `web/vendor/` |
| `desktop_tools/` | Run on the Mac, never the Pi. `preview_theme.py`: local read-only preview (`preview_handler.py`, `preview_server.py`). `connect_pi.py`: joins the Pi's shared tmux session |
| `examples/` | Mock files to try the Calibration and Offline Data tabs: a calibration tumble, its fitted calibration and a survey scan. onyx makes them: `py -3 examples/bench_mock_data.py --out <folder>` in terrasight-simulations-and-algorithms |
| `web/` | Browser-only values, plots, and connection status. `pages/` (HTML), `assets/` (style, font licence, housing photo), `live/` (instrument views, VN-100 pose and capsule), `live_calibration/`, `offline/` (Calibration and Offline Data), `recordings/`, `onyx/` (the onyx runtime: Pyodide loader and call bridge), and the git-ignored `vendor/`. Pages keep flat URLs such as `/pose.js`; the servers look each name up with `web_assets.py` |
| `tests/` | `unit/` mirrors the source packages, one `test_<module>.py` per module; `integration/` runs real modules together and entry points as scripts; `browser/` mirrors `web/` (Node, no packages). Shared helpers (`analysis_helpers.py`, `calibration_model.py`, `serial_fakes.py`, ...) sit in `tests/`; `browser/onyx_stub.cjs` stands in for onyx in the page tests |

Entry points run by path from any directory; each adds the repository root to `sys.path` when run directly. `connection.local.json` stays at the repository root.

`VN100Reader` owns the serial file descriptor and writes decoded samples to `Measurements`. `/api/events` streams measurement batches using a sequence cursor; `/api/samples?after=N` remains available for diagnostics. The stream disables TCP buffering delays and the browser reconnects automatically. There is no database, generic sensor framework, or separate deployment. Other sensors and recording controls will be added in later steps when their requirements are known.

## Test

```bash
python3 -m unittest discover -s tests -v
node tests/browser/run_all.cjs
```

Node.js is needed for development only. `run_all.cjs` runs every browser test in its own process. Serial reader tests use a fake port (`tests/serial_fakes.py`) and run anywhere; the pseudo-terminal tests skip outside POSIX, and the onyx-backed tests skip without numpy, scipy and onyx (set up the `.venv` described under Calibration and Offline Data to run them). The page tests use `tests/browser/onyx_stub.cjs`; `tests/browser/onyx/onyx_runtime_integration.cjs` runs the real onyx under the real Pyodide and is skipped until `python -m browser_setup` has been run. The algorithms themselves are tested in terrasight-simulations-and-algorithms. Coverage:

```bash
python3 -m coverage run --source=dashboard,sensors,offline_analysis,desktop_tools,browser_setup,browser_api -m unittest discover -s tests
python3 -m coverage report
node --test --experimental-test-coverage tests/browser/live/*.cjs tests/browser/live_calibration/*.cjs tests/browser/offline/*.cjs tests/browser/onyx/*.cjs
```

`tests/browser/live/browser_timing.cjs` runs the actual browser code with a deterministic 40 Hz input and verifies that displayed values update at least 15 times per second, with no healthy-input gap above 100 ms. The original request/response polling loop fails with a 200 ms gap even before network latency is added.

`tests/browser/live/pose.cjs` checks the right-handed body-to-NED 3-2-1 rotation: positive yaw turns +X toward +Y, positive pitch turns +X toward -Z, and positive roll turns +Y toward +Z. It also verifies that screen-right cross screen-up points toward the camera and that positive NED yaw projects clockwise from above the table. A reversed camera basis originally mirrored yaw and roll; correcting the camera removes that reflection without per-axis sign changes. The temporary roll-only correction was removed. Received measurements, numeric readouts, and plots retain their original signs; no attitude filtering is added. Physical confirmation remains a bench check.

The illustrative rugged housing follows the supplied product image: red chamfered casing, silver mounting tabs, black connector and gold contacts. Connector placement on -X and the side tabs follow VectorNav's [public mechanical drawing](https://www.vectornav.com/docs/default-source/mechanical-drawings/vn-100-cr-asm_v7.0.0.pdf). The supplied image is included unchanged in the expandable Housing Reference. The model is a visual aid, not a dimensional CAD model.

The serial tests use a fake port and, on POSIX, pseudo-terminals to check fragmentation and device replacement without touching the physical sensor. Physical movement response, accuracy, Ethernet connectivity, and combined-sensor operation require separate bench checks.

## Data and Credentials

Keep captures and credentials outside Git. The current bench captures live separately on the Pi at `~/terrasight-bench/captures/`. New recordings are saved alongside earlier captures with unique filenames; existing captures are never overwritten. Connection details and approved bench results are maintained in Notion.

## MC95A Live Voltage Monitor

The MC95A has a separate small monitor in the same checkout. Run it on the Pi with the MCC library installed; it can run alongside the VN-100 app on port 8000. Stop other MCC172 readers first: one process must own the HAT.

```bash
~/venvs/mcc172/bin/python ~/terrasight-gui/dashboard/mc95a_app.py
```

Open `http://mypi.local:8001`. The monitor continuously acquires CH0 and CH1 simultaneously at 10,240 samples/s per channel from board address 0 and explicitly disables/verifies IEPE on both channels. `--address` selects another board. It shows both channels’ latest 1,024-sample voltage waveforms, 100 ms AC RMS (block mean removed), peak-to-peak voltage, mean voltage, and up to 60 seconds of RMS history. Values use microvolts; no magnetic-field calibration is applied. Waveforms are consecutive hardware samples; history timestamps are Pi block-receipt times. Display polling is independent of acquisition, so browsers may skip blocks. Overruns/incomplete blocks are reported and restart acquisition with a new history; stale data is hidden. Pause Plots freezes only the browser plots, with numeric acquisition continuing. Closing the browser does not stop acquisition; Ctrl+C in the shared Pi terminal stops the server and ADC scan.

This monitor does not save raw recordings. Earlier finite captures remain under `~/bench-data/mc95a/`. Acquisition readiness does not establish sensor response or field accuracy.

### Magnetic Field and Spectrum

The MC95A monitor uses onyx in its Python environment (installed as in Run on the Pi), which brings NumPy. An independent 8,192-sample rolling buffer per channel (0.8 seconds at 10.24 kS/s) produces a mean-removed, Hann-windowed, one-sided power spectral density, updated every 100 ms. The spectrum shows voltage amplitude spectral density in µV/√Hz, 1.25 Hz bin spacing, and the largest bin within 10–3,000 Hz. This peak may be noise; it is not a validated source frequency. Range selection changes only the plot. The Pi computes the statistics and spectra with onyx (`instruments.mc95a`, `instruments.mc95a_spectrum`); the browser's gain and sensitivity are applied, and the peaks picked, by onyx in the page (`instruments.mc95a_view`).

Estimated AC Magnetic Field integrates the voltage PSD over approximately 50–1,000 Hz (one 1.25 Hz guard bin at each edge retains the Hann main lobe of a tone exactly on the boundary) and divides its RMS voltage by a flat sensitivity. The default manufacturer nominal 1 mV/mG gives 100 nT per mV (100,000 nT per V). The browser sensitivity input can substitute a certificate value in mV/mG; it is display-only, is saved per browser origin, and does not apply frequency-dependent calibration or phase reconstruction. Estimates include system noise and motion artifacts; no static field, vector, or instantaneous magnetic-field waveform is inferred. The field trend uses overlapping 0.8-second windows, and resets across acquisition restarts.

### Compare Two MC95As

The monitor acquires CH0 and CH1 of one MCC172 simultaneously (channel mask 3) at 10,240 samples/s **per channel**, with IEPE explicitly disabled and verified on both. Connect both sensors to the selected board (default address 0). An installed second HAT is unused by this monitor; it must have a different hardware address. No cross-board synchronization is claimed.

All four plots overlay CH0 in green and CH1 in amber, with per-channel voltage, field and peak-frequency readouts. Each channel has an independent spectral buffer, history, and sensitivity input. Channel visibility controls affect only the plots. The sample count is per channel. Keep the sensors parallel and close together for a first comparison, then vary one sensor’s orientation or distance. Similarity of the signals is a bench check, not a presumed result; each input also records electronics noise, including when no sensor is connected.

### Pause Acquisition for a Signal-Cable Swap

**Pause Acquisition** requests a hardware scan stop on both CH0 and CH1. Wait for **Acquisition Paused** before changing signal connections. That status is acknowledged only after scan stop and cleanup return successfully; a stop failure reports an error rather than a paused state. The server and browser stay available, and the sample counter stops. **Resume Acquisition** reinitializes the HAT, verifies IEPE off on both channels, and starts a new scan with cleared spectral buffers and plot history. Controls are shared across browsers and require the same GUI origin. **Pause Plots** continues to freeze only the browser display and does not stop acquisition. Pausing acquisition does not power down the Pi; changes to HAT stacking or address jumpers still require shutdown and disconnected power.

### Three Sensors Across Two HATs

Use `dashboard/mc95a_app.py --third` for S1 = HAT 0 CH0, S2 = HAT 0 CH1, S3 = HAT 1 CH0 (or the selected `--address` and next address). `--start-paused` opens the GUI without starting acquisition. All configured inputs are stopped before Pause is acknowledged. IEPE is disabled/verified on both inputs of both boards, including the unused fourth input. HAT 1 uses the shared slave ADC clock, configured before HAT 0 starts the master clock. Rates and clock synchronization flags are checked. Each board starts a separate continuous scan; sample-zero and cross-board phase alignment are not established without a common trigger. Voltage windows and spectra can be compared, but cross-board phase or propagation delay must not be inferred. An error/overrun on either board restarts the whole acquisition with cleared history.

With the GUI process stopped, `~/venvs/mcc172/bin/python ~/terrasight-gui/sensors/mc95a_capture_three.py` saves a complete five-second raw three-input capture and labeled metadata under `~/bench-data/mc95a/three_sensor_<UTC>/`. The CSV retains all samples; spectral summaries discard the first second. S1/S2/S3 are port labels rather than serial-number identities or declarations of sensor health.

## Unified Bench Dashboard

Run `~/venvs/mcc172/bin/python ~/terrasight-gui/dashboard/bench_app.py --third` in the Pi's shared terminal, then open `http://mypi.local:8000/`. All instruments start stopped. Overview, VN-100, MC95A and Connect to Pi share one server. The existing VN-100 pose/plots/CSV recording and the MC95A plots remain available as instrument tabs. Start/Stop VN-100 controls its serial reader; MC95A Pause/Resume controls all configured ADC scans. The default VN-100 serial path is the previously used FTDI by-id path; override it with `--device` if the adapter changes. An unplugged VN-100 does not block the rest of the dashboard. Co-display does not establish VN-100/MCC172 time alignment.

Pi health samples CPU temperature and firmware voltage/throttling flags every three seconds, independent of the browser. At 75°C it requests MC95A pause and stops VN-100 reception/recording; restart controls remain blocked until temperature drops below 70°C. Acquisition remains stopped after cooling until manually resumed. Current flags are distinguished from earlier-this-boot flags. Missing telemetry is shown as unknown, not interpreted as healthy. This is a conservative acquisition-load guard, not physical cooling or a guarantee against overheating; retain the Pi's built-in thermal protections and use adequate airflow/active cooling. No fan settings or firmware/kernel settings are changed.

Connect to Pi provides a Terminal SSH link and copy buttons for the combined SSH/tmux join command, dashboard startup and shutdown commands. Passwords stay in Terminal. The local Mac file `Connect to Terrasight.command` can be double-clicked to open the same shared session; it contains no password. The browser cannot display this connection panel until the Pi's dashboard server is running, so retain the local launcher or the command for bootstrapping after shutdown. The standalone VN-100 and MC95A entry points remain available; do not run standalone readers alongside the unified server on the same hardware.

### AP230 Live View

The unified dashboard includes an AP230 tab at `http://mypi.local:8000/ap230`. Connect the supplied APS interface box to a Pi USB port; the default stable device path identifies interface serial AP0D3YPD. Override it with `--ap230-device` if needed. Start AP230 opens the port at 9600 baud and requests Auto-Send if no valid readings arrive. Pause Acquisition sends Stop and closes the port. The thermal guard stops AP230 along with the other readers.

The Pi keeps the readings in gauss as received; onyx in the browser shows X/Y/Z and total field in microtesla (1 G = 100 µT), with 15/30/60-second history and Freeze Plots. Until onyx has loaded the raw gauss values are shown, without |B|. History is held in memory; no continuous recording is started by this view. Restarting acquisition clears history. Stale or disconnected values are hidden; Pi receipt times do not establish sensor timing or synchronization. Do not run a separate AP230 capture/reader while the GUI owns the port.

### MC95A Display Refresh

The MC95A detail view targets one request every 100 ms, including transfer and drawing time. It requests only new history points and the spectrum bins needed for the selected frequency range; gzip reduces transfer size. The browser retains the 60-second history and clears prior data when the acquisition history or server restarts. Waveform samples, ADC acquisition rate, spectral analysis and field calculations are unchanged. The configuration line shows the achieved rate of fresh display updates over the last five seconds. Actual refresh depends on the network, selected spectrum range and browser load.

Display regression checks: `python3 -m unittest discover -s tests -p test_mc95a_display.py` and `node tests/browser/live/mc95a_display.cjs`.

### Shared Instrument Views

Overview and its MC95A/AP230 instrument iframes use one compressed incremental telemetry feed targeting 10 display updates/s. VN-100 Overview and detail share one continuous event stream targeting 20 display updates/s, retained when switching pages. Existing history seeds each newly opened detail view. Health updates do not overwrite instrument badges. Gain and MC95A sensitivity settings are saved per browser origin and shared immediately across instrument views and other tabs on that origin. The local read-only preview and live Pi serve the same page files; use the live Pi URL for acquisition controls and one consistent settings origin. Display sharing does not establish hardware time synchronization.

The preview requests compressed telemetry, resolves the Pi hostname once, and caches distinct query cursors separately. Both preview and Pi require a page reload after a frontend update. Regression checks include `node tests/browser/live/telemetry.cjs` and `node tests/browser/live/overview.cjs`.

## Calibration and Offline Data

The dashboard's Calibration and Offline Data tabs (`/calibration`, `/offline`) work on files, not live acquisition. They are ported from the Simulation-Examples `calibration_crop`, `sensor_calibration` and `sensor_viewer` windows. The browser reads the chosen file and sends its text with each request to `offline_analysis/web_api/`; the server stores nothing. The local preview answers these requests itself, on the Mac's files, and never forwards them to the Pi; acquisition controls stay read-only there.

All scan and calibration work is done by terrasight-simulations-and-algorithms: `scans` reads, crops, converts units and calibrates (`ScanData`, `MagneticScan`, `ElectromagneticScan`), `scans.views` adapts them to these views (loading the file text, the crop window, channel pre-selection, degrees and nT for the plots, the Offline Data graphs), `calibration` fits (`EllipsoidCalibration`, `ImuCalibration`, `MagneticCalibrator`) and `navigation` turns raw IMU readings into angles. terrasight only passes requests to it.

**Raw IMU readings.** onyx calibrates with yaw/pitch/roll. When a file has no yaw, pitch and roll columns but has a raw accelerometer triple (`acc_x…`, `accel_*`, `acceleration_*_m_s2`, `specific_force_*`; m/s², or g with `g` in the name) onyx computes `imu_yaw_rad`, `imu_pitch_rad` and `imu_roll_rad` and adds them to the scan (`navigation.imu_attitude`). Axes are the IMU body axes forward/right/down; a level IMU at rest reads (0, 0, −g), as the VN-100 does. With a gyroscope triple (`gyro_*`, `angular_rate_*_rad_s`, `omega_*`; rad/s, or deg/s with `deg`/`dps` in the name) and a time axis, onyx `StrapdownNavigator` integrates the rates: roll and pitch are levelled from the first 10 rows, so **the recording must start still**, and yaw starts at 0, so it is relative to the starting heading (start facing north for true headings) and drifts with gyro bias. Equal receipt times (several packets read together) are spread evenly. With an accelerometer only, each row's roll and pitch come from gravity (right only while the IMU is not accelerating) and yaw is 0; such angles cannot drive the IMU method, which needs turns about all three axes, so use the ellipsoid method. Files that already have yaw/pitch/roll (the VN-100) keep their own. **Show Yaw/Pitch/Roll** says when angles were computed and what their yaw means; saved crops include the computed columns when selected.

**Calibration.** Open a CSV, TSV, whitespace text or JSON scan, including the Pi's VN-100 recordings. The sensor type (magnetic or electromagnetic) pre-selects the B-axis channels (`Bx [nT]`, `field_T_2`, `magnetic_x_gauss`; `Bx_re`, `field_T_imag_1`, `theta_rad_2`) and the IMU channels (`acc_*`, `gyro_*`, yaw/pitch/roll, `qw`…, `acceleration_*`, `angular_rate_*`); change the selection in the channel list if a name was missed. B axes, IMU and other channels are drawn in separate strips, each channel scaled to its strip. Drag across the plot, or type start and end, to mark the calibration window. **Save Cropped…** downloads the sample axis plus the selected channels inside the window (edges included). **Show Yaw/Pitch/Roll** opens the attitude of the rows inside the window, in degrees as the calibration reads them, with each angle's range; it follows the window as you drag and warns when an angle column is not selected. **Extract Calibration File…** fits the window and selected channels with the options under Fit Magnetic Calibration and saves the onyx calibration JSON in one step. The sample axis is the first of `time`/`timestamp`/`t`/`received_utc`, `distance_m`, `s`, `source_index`/`sample`/`index`, else the row number; ISO-8601 times become seconds from the first row, and nested JSON values are flattened (`field_T.real[0]` → `field_T_real_0`).

**Calibrate from File…** is the one-button calibration: import a calibration scan (any file the view reads, for example a saved crop) and every row of it is fitted with the onyx `calibration` package, no scan needs to be open. The file decides the calibration: with yaw, pitch and roll columns (its own, or computed from a raw IMU) it uses the IMU method, without them the ellipsoid method (without IMU); the panel says which it chose, why, and how many rows were used. **Fit Cropped Window** instead fits the open scan's window and selected channels. Both offer the result as onyx JSON (`onyx-vector-calibration/1`). For the window fit, method `auto` uses `imu` when yaw, pitch and roll are selected (offset, scale, soft iron, misalignment to the IMU and the Earth field), otherwise `ellipsoid` (|B| is calibrated; components keep the sensor's misalignment). The reference |B| defaults to WMM2025 Bar-Gyora, 45,201.5 nT. Mounting matters only for the ellipsoid method: `enu` means sensor X/Y/Z point east/north/up when level and facing north (the synthetic data), `body` means forward/right/down (the VN-100). **Download Calibrated Scan** applies the fitted or an opened calibration JSON to every row of the open scan, as `C (B_raw − b)`, and downloads the sample axis plus `B_east_nT`, `B_north_nT`, `B_up_nT` and `B_total_nT`. It rotates with the scan's yaw/pitch/roll when present, else it assumes a level, north-facing sensor. B units come from the column names (T, µT, nT, gauss; none means nT); angle columns with `rad` or `deg` in the name use that unit, otherwise values beyond ±2π are read as degrees. Rows with a missing value are skipped.

Both tabs need the onyx-calibration package (numpy, scipy, Python 3.12+). Without it every analysis request answers 503 with the reason and the Fit badge shows Fit Unavailable. For development, install a terrasight-simulations-and-algorithms checkout in editable *compat* mode, then set up the browser runtime. On the Mac:

```bash
python3.12 -m venv .venv && .venv/bin/pip install -e ../terrasight-simulations-and-algorithms --config-settings editable_mode=compat
.venv/bin/python -m browser_setup
.venv/bin/python desktop_tools/preview_theme.py
```

The Pi uses the onyx installed in `~/venvs/mcc172` (see Run on the Pi), the same venv as the MCC172 library.

**Offline Data.** Open a magnetic and/or electromagnetic file. The main page shows |B| over the sample index (counted from the first row): magnetic |B|, and electromagnetic |B| (peak, all axes). Clicking a graph opens that sensor's per-axis page with a marker at the clicked sample; **← Back** returns. Magnetic data gives three graphs (B along each axis); electromagnetic data gives six (peak amplitude √(Re² + Im²) along each axis on the left, phase atan2(Im, Re) in degrees on the right). onyx builds every graph in the page (`scans.views.axis_frame`); the file's vectors are handed to it once and each slider move only sends the angles. The θ and φ sliders rotate the measuring axes: θ is the angle of the third axis from the file's third axis (Up), φ its azimuth from the first axis (East). Rotated axes are primed (E′, N′, U′), **Reset Axes** returns to the file's axes, and |B| is the same in every frame. Values are shown in nT. The magnetic vector is `combined_field_T` when present, else columns such as `Bx/By/Bz`, `magnetic_x_gauss…` or a calibrated scan's `B_east_nT…`; the electromagnetic phasor is `field_T.real/imag` or `Bx_re/Bx_im`-style columns. Axes are E/N/U for east-north-up files, else x/y/z.

**Apply calibration in Offline Data.** **Open Calibration…** takes an onyx calibration JSON (for example one extracted in the Calibration tab), and **Apply Calibration** corrects the open magnetic file with it on the server (`/api/offline/calibrate`). The magnetic graphs then show the calibrated B east/north/up in nT. Rows with a missing B or angle are dropped. The scan's yaw/pitch/roll rotate the field when present; without them the sensor is taken as level and facing north. **Remove Calibration** returns to the file's values, and opening a new magnetic file clears the calibration. Applying opens a new window (`/angles`; **Show Angles** reopens it) with these angles in degrees:

- **Calibration:** the sensor mounting, which is the aerospace Z-Y-X yaw/pitch/roll of the rotation part of the correction matrix (C = R S). The IMU method fits it; the ellipsoid method declares it.
- **Earth field:** declination and inclination of the fitted Earth field (IMU method only).
- **Calibration scan:** its yaw/pitch/roll. Calibrations fitted in the Calibration tab from scans with attitude now store these under the extra key `calibration_attitude`; onyx ignores the key.
- **Open scans:** the yaw/pitch/roll of every open scan.

The window updates while Offline Data stays open.

**Save files in Offline Data.** **Save Magnetic Scan** and **Save Electromagnetic Scan** download copies in their original file formats. After applying a calibration, **Save Calibrated Scan CSV** downloads the calibrated magnetic scan with its sample axis and east, north, up, and total field in nT. **Save Open Calibration JSON** downloads the currently opened calibration file.

Regression checks: the tests under `tests/unit/offline_analysis/`, `tests/integration/test_offline_calibrate_flow.py` and `tests/integration/test_raw_imu_calibration.py` (a tumble recorded with only an accelerometer and gyroscope, fitted and applied end to end; they skip without numpy, scipy and onyx) and `node tests/browser/offline/scan_views.cjs`. The analysis itself is tested in terrasight-simulations-and-algorithms (`tests/unit/scans_tests/views_tests/`, `calibration_tests/`, `navigation_tests/`).

### Live Calibration

The VN-100 and AP230 views have a **Live Calibration** panel. **Open Calibration…** takes an onyx calibration JSON (`onyx-vector-calibration/1`, for example one extracted in the Calibration tab), and the view then also shows the calibrated field east/north/up and |B| in nT next to the raw values. The panel shows the calibrated |B| beside the calibration's reference |B| as a quick check. **Remove Calibration** returns to raw values only.

onyx applies the calibration in the page (`calibration.live_calibration`, under Pyodide), one batch of samples per update: `C (B_raw − b)` in the IMU body frame forward/right/down, then rotated to east/north/up. onyx also checks the file when it is opened; a saved calibration waits until onyx has loaded. VN-100 samples are rotated with their own yaw/pitch/roll. The AP230 has no attitude, so its calibrated field assumes a level, north-facing sensor. Only |B| is meaningful while it is turned. With an ellipsoid calibration, |B| is calibrated, but the components keep the sensor's misalignment.

This is display-only: the Pi, raw plots, CSV recordings and other browsers are unchanged. The calibration is saved per sensor in this browser for the dashboard's origin. It survives page reloads and reaches other tabs on that origin. The local preview and the live Pi URL are different origins, so each keeps its own. Use a calibration fitted for the same sensor and mounting; the panel cannot tell which sensor a calibration was fitted on.

Regression checks: `node tests/browser/live_calibration/live_calibration_panel.cjs`, `node tests/browser/onyx/onyx_runtime_integration.cjs` (the real onyx compared with its own output for `examples/mock_calibration.json`), and `python3 -m unittest discover -s tests -p "test_bench_handler*.py"`. On Windows, `tests/posix_stubs.py` lets the serial sensor modules import for tests that never open a port.
