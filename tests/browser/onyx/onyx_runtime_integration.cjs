/* Integration: the real onyx under the real Pyodide (web/vendor, from python -m browser_setup),
   through web/onyx/onyx-runtime.js, for every call the pages make. Expected values are
   onyx's own (hand-derived or from VectorCalibration.calibrated_enu on examples/mock_calibration.json).
   Skipped, with a note, when web/vendor has not been set up. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ROOT, WEB, webFile } = require('../web_files.cjs');
const { OnyxRuntime } = require(webFile('onyx-runtime.js'));

const VENDOR = path.join(WEB, 'vendor');
const close = (actual, expected, tolerance, label) => expected.forEach((value, k) =>
  assert.ok(Math.abs(actual[k] - value) <= tolerance, `${label}: ${actual} != ${expected}`));

/** Node's version of the page loader: the same files, read from web/vendor. */
async function nodeLoader() {
  const { loadPyodide } = await import(pathToFileURL(path.join(VENDOR, 'pyodide', 'pyodide.mjs')).href);
  const pyodide = await loadPyodide({ indexURL: path.join(VENDOR, 'pyodide') + path.sep });
  await pyodide.loadPackage('numpy');
  const manifest = JSON.parse(fs.readFileSync(path.join(VENDOR, 'onyx', 'onyx-wheel.json'), 'utf8'));
  const purelib = pyodide.runPython("import sysconfig; sysconfig.get_paths()['purelib']");
  pyodide.unpackArchive(new Uint8Array(fs.readFileSync(path.join(VENDOR, 'onyx', manifest.wheel))), 'wheel', { extractDir: purelib });
  pyodide.FS.writeFile(`${purelib}/onyx_api.py`, fs.readFileSync(path.join(VENDOR, 'onyx', manifest.api), 'utf8'));
  return { api: pyodide.pyimport('onyx_api').API, version: manifest.version };
}

(async () => {
  if (!fs.existsSync(path.join(VENDOR, 'pyodide', 'pyodide.mjs')) || !fs.existsSync(path.join(VENDOR, 'onyx', 'onyx-wheel.json'))) {
    console.log('SKIP: web/vendor is not set up (python -m browser_setup)');
    return;
  }
  const onyx = new OnyxRuntime(nodeLoader);
  await new Promise(resolve => onyx.subscribe(r => { if (r.state !== 'loading') resolve(); }));
  assert.equal(onyx.state, 'ready', onyx.reason);

  // AP230: 1 G = 100 µT; |B| of (30, -40, 0) is 50.
  assert.deepEqual(onyx.call('ap230_microtesla', { rows: [[1, 0.3, -0.4, 0]] }), [[1, 30, -40, 0, 50]]);

  // MC95A: gain 10, 2 mV/mG: 0.004 V band RMS is 20 nT; waveform in µV over ms.
  const view = onyx.call('mc95a_channel_view', { sample_rate_hz: 1000, gain: 10, sensitivity: 2,
    channel: { latest: { t: 1, waveform_V: [0.01, -0.01], ac_rms_V: 0.01, peak_to_peak_V: 0.02, mean_V: 0, clipping: false },
      history: [{ t: 1, ac_rms_V: 0.01, band_rms_V: 0.004 }], spectrum: { frequency_Hz: [0, 200], asd_V_sqrtHz: [0, 0.001], band_rms_V: 0.004, peak_Hz: 200 } } });
  assert.deepEqual(view.wave.map(p => [...p]), [[0, 1000], [1, -1000]]);
  close([view.values.field_nT, view.field[0][1]], [20, 20], 1e-9, 'MC95A field');
  assert.equal(view.values.peak_Hz, 200);
  assert.throws(() => onyx.call('mc95a_channel_view', { sample_rate_hz: 1000, gain: 0, channel: {} }), /gain/,
    'a cleared gain field is an error reply, not a Pyodide crash');

  // Live calibration: the mock calibration matches VectorCalibration.calibrated_enu.
  const text = fs.readFileSync(path.join(ROOT, 'examples', 'mock_calibration.json'), 'utf8');
  assert.equal(onyx.call('calibration_summary', { text }).method, 'imu');
  const [withAttitude, missing] = onyx.call('calibrate_live', { text, unit: 'tesla', fields: [[20e-6, -5e-6, 40e-6], null], attitudes: [[30, -10, 45], [0, 0, 0]] });
  close(withAttitude.enu, [-20331.940915107833, 29053.442710312884, -26376.111637991267], 1e-6, 'calibrated ENU');
  assert.equal(missing, null, 'a missing reading stays missing (None becomes null)');
  assert.throws(() => onyx.call('calibration_summary', { text: '{}' }), /not a onyx-vector-calibration\/1/);

  // Offline graphs: registered once, rotated per call, traces as typed arrays (NaN for missing).
  assert.equal(onyx.call('offline_register', { key: 'm', sensor: 'magnetic', labels: ['x', 'y', 'z'], field: [[3, 4, 0], [null, 1, 1]] }), 2);
  const magnitude = onyx.call('offline_magnitude', { key: 'm' }).traces['|B|'];
  assert.ok(magnitude instanceof Float64Array);
  assert.deepEqual([magnitude[0], Number.isNaN(magnitude[1])], [5, true]);
  const rotated = onyx.call('offline_axes', { key: 'm', theta_deg: 0, phi_deg: 90 });
  assert.equal(rotated[0].title, 'Magnetic B along x′');
  close([rotated[0].traces['B_x′'][0], rotated[1].traces['B_y′'][0]], [4, -3], 1e-12, 'phi 90 turns x toward y');

  // Recording: the document is onyx-scan/1 with the AP230 gauss columns.
  const recording = JSON.parse(onyx.call('recording_document', { sensor: 'ap230', started_ms: 0,
    samples: [{ time: 1, sequence: 1, magnetic_x_gauss: 0.1, magnetic_y_gauss: 0, magnetic_z_gauss: 0 }] }));
  assert.deepEqual([recording.format, recording.samples[0].magnetic_x_gauss], ['onyx-scan/1', 0.1]);
  console.log(`PASS: onyx ${onyx.version} under Pyodide: AP230, MC95A, live calibration, offline graphs and recordings`);
})().catch(error => { console.error(error); process.exitCode = 1; });
