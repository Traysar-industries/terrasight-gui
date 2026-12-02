/* Tests web/live/mc95a.js as the bench iframe sees it (fed by a fake BenchTelemetry): what it
   asks onyx (gain, sensitivity, frequency range and the channel's raw telemetry) and how it shows
   onyx's view (readings, peaks text, plot autoscaling and line gaps), the badge and notices for
   every acquisition state, paused plots, the acquisition command and shared settings; the raw
   view before onyx loads; then the stand-alone page losing its connection. onyx is a stub with
   canned views (the conversions themselves are tested in terrasight-simulations-and-algorithms). */
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { runWebScript } = require('../web_files.cjs');
const { fakeCanvas } = require('../fake_canvas.cjs');
const { onyxStub } = require('../onyx_stub.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));

// onyx's canned view of channel 0, chosen by the request (no conversion is computed here).
const VIEW = { wave: [[0, 1000], [0.1, -1000], [0.2, 3000]], trend: [[-50, 1000], [0, 2000]], field: [[0, 200]],
  spectrum: [[50, 2], [100, 1], [150, 5], [200, 3], [250, 4], [400, 6]], peaks: [[400, 6], [150, 5]], marker: [200, 3],
  values: { ac_uV: 1000, pp_uV: 2000, mean_adc_uV: 500, field_nT: 100, peak_Hz: 200, adc_ac_mV: 2, adc_min_mV: -2, adc_max_mV: 6, clipping: false } };
function view(args) {
  const big = args.channel.latest.ac_rms_V === 0.006, narrow = args.min_hz === 100;
  return { ...VIEW, wave: big ? [[0, 10000], [0.1, -10000], [0.2, 30000]] : VIEW.wave,
    peaks: narrow ? [[150, 5]] : VIEW.peaks, spectrum: narrow ? VIEW.spectrum.slice(1, 5) : VIEW.spectrum,
    values: { ...VIEW.values, ac_uV: big ? 3000 : args.gain === 1 ? 2000 : 1000, field_nT: args.sensitivity === null ? null : 100 } };
}

function page({ telemetry, fetch = () => new Promise(() => {}), onyx = onyxStub({ mc95a_channel_view: view }) }) {
  const nodes = new Map(), clock = { now: 0 };
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { ...fakeCanvas(400, 200), id, value: { 'frequency-range': '0:500' }[id] || '1', checked: true,
      textContent: '', className: '', disabled: false, style: {}, parentElement: { style: {} } });
    return nodes.get(id);
  };
  const window = { devicePixelRatio: 1, addEventListener() {}, BenchTelemetry: telemetry, Onyx: onyx };
  window.parent = telemetry ? {} : window;
  const context = vm.createContext({ console, document: { getElementById: node }, window, performance: { now: () => clock.now },
    localStorage: { getItem: () => null }, setTimeout() {}, AbortSignal: { timeout() {} }, fetch });
  runWebScript('mc95a.js', context);
  return { node, clock, onyx, text: id => node(id).textContent };
}

let sequence = 0, listener, settingsChanged, gain = 2;
const sets = [], maxima = [], requests = [];
const telemetry = { subscribe(fn) { listener = fn; }, setSpectrumMaximum: value => maxima.push(value),
  settings: { gain: () => gain, sensitivity: () => 1, set: (...args) => sets.push(args), subscribe(fn) { settingsChanged = fn; } } };
const F = Array.from({ length: 11 }, (_, i) => i * 50);
const asd = microvolts => microvolts.map(v => v * 2e-6);
const frame = (extra = {}, latest = {}) => ({ mc: { stream_id: 1, sequence: ++sequence, status: 'live', sample_rate_Hz: 10240,
  samples_per_channel: 1024, timing: 'Simultaneous sampling', thermal_guard_active: false, error: null,
  channels: [{ channel: 0, label: 'Sensor A', latest: { t: 100, waveform_V: [.002, -.002, .006], ac_rms_V: .002, peak_to_peak_V: .004,
    mean_V: .0005, clipping: false, ...latest },
  history: [{ t: 30, ac_rms_V: .002, band_rms_V: .002 }, { t: 50, ac_rms_V: .002, band_rms_V: null }, { t: 100, ac_rms_V: .004, band_rms_V: .004 }],
  spectrum: { frequency_Hz: F, asd_V_sqrtHz: asd([1, 2, 1, 5, 3, 4, 1, 1, 6, 1, 1]), band_rms_V: .002, peak_Hz: 200 } }], ...extra },
  display_rate_hz: 12.5 });

(async () => {
  const { node, clock, text, onyx } = page({ telemetry, fetch: async (url, options) => { requests.push([url, options.method]); return reply; } });
  let reply;
  const values = () => ['ac-0', 'pp-0', 'mean-0', 'field-0', 'frequency-0'].map(text);
  assert.equal(node('gain-0').value, '2', 'the shared gain setting is shown');
  assert.equal(text('raw-output'), 'No fresh amplifier-output readings.');
  assert.deepEqual(values(), ['—', '—', '—', '—', '—']);

  listener(frame());
  assert.deepEqual([text('status'), node('status').className], ['Live', 'badge live']);
  assert.equal(text('config'), 'IEPE off · 10,240 samples/s/channel · 1,024 samples/channel · Display: 12.5 updates/s');
  assert.equal(text('label-0'), 'Sensor A'); assert.equal(node('label-1').parentElement.style.display, 'none', 'one channel shown');
  assert.equal(text('notice'), 'Simultaneous sampling. Compare sensors held still with parallel axes.');
  // The page sends the raw channel with the shared gain and sensitivity and shows onyx's values.
  const sent = onyx.named('mc95a_channel_view').at(-1);
  assert.deepEqual([sent.gain, sent.sensitivity, sent.sample_rate_hz, sent.channel.latest.ac_rms_V, sent.channel.history.length],
    [2, 1, 10240, 0.002, 3]);
  assert.deepEqual(values(), ['1,000', '2,000', '500', '100', '200.00']);
  assert.equal(text('raw-output'), 'S1: 2 mV AC RMS · -2 to 6 mV · ADC clipping: no');
  assert.ok(onyx.named('mc95a_channel_view').some(args => args.min_hz === 0 && args.max_hz === 500), 'the chosen range is sent');
  assert.equal(text('spectrum-note'), 'Latest 0.8 s per channel · Hann window · 1.25 Hz bin spacing. All traces use the same axes.');
  // onyx's peaks and 200 Hz bin, as text.
  assert.equal(text('spectrum-peaks'), 'S1 — #1: 400.00 Hz · 6 µV/√Hz | #2: 150.00 Hz · 5 µV/√Hz\n200 Hz Bin: 200.00 Hz · 3 µV/√Hz');
  // Waveform -1000..3000 µV, padded by 15% of its span (600 µV).
  const wave = node('wave').context;
  ['3600', '2300', '1000', '-300', '-1600', '0 ms', '50 ms', '100 ms', 'µV'].forEach(label => assert.ok(wave.texts().includes(label), label));
  // Trend keeps the last 60 s (t=50, t=100: 1000 then 2000 µV, +15%); the 50 s gap breaks the line.
  const trend = node('trend').context;
  assert.ok(trend.texts().includes('2300') && trend.texts().includes('-60.0 s') && trend.texts().includes('0.0 s'));
  assert.ok(node('field-trend').context.texts().includes('230'), 'field trend: only t=100 has a band value, 200 nT');
  trend.reset(); node('reset').onclick();
  assert.deepEqual([trend.count('moveTo'), trend.count('lineTo')], [5 + 2, 5], 'grid lines plus two unconnected points');

  node('frequency-range').value = '100:300'; node('frequency-range').onchange();
  assert.deepEqual(maxima, [300], 'the shared feed is asked for spectra up to 300 Hz');
  assert.equal(text('spectrum-peaks'), 'S1 — #1: 150.00 Hz · 5 µV/√Hz\n200 Hz Bin: 200.00 Hz · 3 µV/√Hz');
  assert.ok(node('spectrum').context.texts().includes('300.0 Hz'));

  node('sensitivity-0').value = '0'; node('sensitivity-0').oninput();
  assert.deepEqual(sets.at(-1), ['sensitivity', 0, 0]); assert.equal(text('field-0'), '—', 'no field without a sensitivity');
  assert.equal(onyx.named('mc95a_channel_view').at(-1).sensitivity, null, 'an invalid sensitivity is sent as none');
  node('sensitivity-0').value = '1'; node('gain-0').value = '1'; node('gain-0').onchange();
  assert.deepEqual(sets.at(-1), ['gain', 0, 1]); assert.equal(text('ac-0'), '2,000', 'gain 1 shows the amplifier output');
  gain = 51; settingsChanged();
  assert.equal(node('gain-0').value, '51', 'a gain changed in another view is shown here');
  gain = 2; settingsChanged();

  // Pausing the plots keeps drawing the frozen frame (10x larger waveform ignored) while the numbers keep updating.
  node('pause').onclick(); assert.equal(text('pause'), 'Resume Plots');
  wave.reset(); listener(frame({}, { ac_rms_V: .006, waveform_V: [.02, -.02, .06] }));
  assert.ok(wave.texts().includes('3600'), 'the paused wave plot keeps its scale');
  assert.equal(text('ac-0'), '3,000');
  assert.match(text('notice'), / Plots paused; numeric values continue updating\.$/);
  node('pause').onclick(); assert.equal(text('pause'), 'Pause Plots');
  assert.ok(wave.texts().includes('3.6e+4'), 'resumed, the plot rescales to the -10000..30000 µV waveform');

  node('show-0').checked = false; node('show-0').onchange(); listener(frame());
  assert.equal(text('raw-output'), '', 'hidden channels are left out of the raw line');
  assert.match(text('spectrum-peaks'), /^No visible live spectrum/);
  node('show-0').checked = true;

  listener(frame({}, { clipping: true }));
  assert.equal(text('notice'), 'CH0 near ±5 V limit—voltage may be clipped.');
  listener(frame({ status: 'error', error: 'ADC overflow' }));
  assert.deepEqual([text('status'), node('status').className, text('notice'), node('notice').className],
    ['Acquisition Error', 'badge disconnected', 'ADC overflow', 'notice error']);
  listener(frame({ status: 'pausing' }));
  assert.deepEqual([text('status'), text('acquisition'), node('acquisition').disabled], ['Pausing Acquisition', 'Pausing…', true]);
  assert.equal(text('notice'), 'Waiting for acquisition to stop. Wait for Acquisition Paused before changing connections.');
  listener(frame({ status: 'resuming' }));
  assert.deepEqual([text('status'), text('acquisition'), text('notice')], ['Resuming Acquisition', 'Resuming…', 'Waiting for acquisition to restart.']);
  listener(frame({ status: 'paused', thermal_guard_active: true }));
  assert.deepEqual([text('status'), text('acquisition'), node('acquisition').disabled], ['Acquisition Paused', 'Resume Acquisition', true]);
  assert.match(text('notice'), /^Thermal guard: acquisition paused/);
  listener(frame({ status: 'paused' }));
  assert.match(text('notice'), /^ADC acquisition is stopped on all configured channels/); assert.equal(node('acquisition').disabled, false);

  // The acquisition button resumes a paused acquisition and pauses a running one.
  reply = { ok: true, json: async () => frame({ status: 'resuming' }).mc };
  await node('acquisition').onclick();
  assert.deepEqual(requests.at(-1), ['/api/acquisition/resume', 'POST']);
  listener(frame());
  reply = { ok: false, status: 503 }; await node('acquisition').onclick();
  assert.deepEqual(requests.at(-1), ['/api/acquisition/pause', 'POST']);
  assert.match(text('notice'), /^Acquisition command could not be confirmed/);

  // A channel whose sensor sent nothing is marked Not Reporting; the other channel stays live.
  const two = frame(); two.mc.channels.push({ channel: 1, label: 'Sensor B', latest: null, history: [], spectrum: null });
  listener(two);
  assert.deepEqual([text('status'), text('label-1'), text('ac-1'), text('ac-0')], ['Live', 'Sensor B · Not Reporting', '—', '1,000']);
  assert.match(text('notice'), /^Sensor B not reporting; showing the other channels\. /);
  assert.equal(text('spectrum-note'), 'Latest 0.8 s per channel · Hann window · 1.25 Hz bin spacing. All traces use the same axes.');

  // Without a new sequence for 1.5 s the data is stale and the values are blanked.
  clock.now = 2000; const stale = frame(); stale.mc.sequence = sequence - 1; listener(stale);
  assert.deepEqual([text('status'), text('ac-0'), text('notice')], ['Stale', '—', 'No fresh samples. Historical waveforms are hidden.']);
  assert.match(text('config'), /Display: 0\.0 updates\/s$/);
  console.log('PASS: MC95A readings, states, peaks, autoscale, paused plots, commands and settings');

  // Before onyx loads: no converted values or plots, the raw ADC reading in volts.
  const raw = page({ telemetry: { ...telemetry, subscribe(fn) { listener = fn; } }, onyx: onyxStub({}, { ready: false }) });
  raw.clock.now = 3000; listener(frame());
  assert.deepEqual(['ac-0', 'field-0'].map(raw.text), ['—', '—']);
  assert.equal(raw.text('raw-output'), 'S1: 0.002 V AC RMS at the ADC (raw; onyx not loaded) · ADC clipping: no');
  assert.equal(raw.text('spectrum-peaks'), 'Converted plots need onyx.');
  console.log('PASS: MC95A raw values until onyx is ready');

  const alone = page({ telemetry: undefined, fetch: async () => { throw new Error('offline'); } });
  await flush();
  assert.deepEqual([alone.text('status'), alone.text('notice'), alone.node('acquisition').disabled],
    ['Pi Unreachable', 'Connection lost. Retrying automatically.', true]);
  console.log('PASS: MC95A stand-alone page reports a lost connection');
})().catch(error => { console.error(error); process.exitCode = 1; });
