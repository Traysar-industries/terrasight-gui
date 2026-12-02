// Tests web/live-calibration-panel.js: the saved calibration per sensor, the status text,
// the panel's Open/Remove behavior and what it asks onyx (a stub with canned replies;
// onyx's calibration math is tested in terrasight-simulations-and-algorithms). Minimal fake DOM and storage.
// Run: node tests/browser/live_calibration/live_calibration_panel.cjs
const assert = require('node:assert/strict');
const { webFile } = require('../web_files.cjs');
const { onyxStub } = require('../onyx_stub.cjs');
const { LiveCalibrationPanel, CalibrationStore, SENSORS, statusText } = require(webFile('live-calibration-panel.js'));

const TEXT = '{"format": "onyx-vector-calibration/1", "method": "imu"}';
const SUMMARY = { method: 'imu', sample_count: 600, reference_nt: 45200 };
const replies = () => ({
  calibration_summary: ({ text }) => { if (text !== TEXT) throw new Error('not an onyx-vector-calibration/1 calibration'); return SUMMARY; },
  calibrate_live: ({ fields }) => fields.map(field => (field ? { enu: [0, 45000, 0], total: 45000 } : null)),
});

/** A Storage-like map; ``refuse`` makes setItem throw like a full or blocked store. */
function fakeStorage(refuse = false) {
  const items = new Map();
  return { items, getItem: key => items.get(key) ?? null, removeItem: key => items.delete(key),
    setItem(key, value) { if (refuse) throw new Error('QuotaExceededError'); items.set(key, String(value)); } };
}
/** An element stand-in with listeners, text and a disabled flag. */
function fakeElement() {
  const listeners = {};
  return { textContent: '', disabled: false, value: '', files: [],
    addEventListener(type, listener) { listeners[type] = listener; }, fire(type) { return listeners[type](); } };
}
/** A container whose querySelector returns one stable fake per selector. */
function fakeContainer() {
  const elements = {};
  return { elements, innerHTML: '', querySelector: selector => (elements[selector] ??= fakeElement()) };
}
const file = (name, text) => ({ name, text: async () => text });

// Store: save, load (unparsed: onyx checks it), discard unreadable entries, report refused writes.
const storage = fakeStorage(), store = new CalibrationStore('vn100', storage);
assert.equal(store.load(), null);
assert.equal(store.save('cal.json', TEXT), true);
assert.deepEqual(store.load(), { name: 'cal.json', text: TEXT, summary: null });
assert.deepEqual([...storage.items.keys()], ['live-calibration-vn100']);
storage.items.set('live-calibration-vn100', '{"name":"cal.json","text":"{"');
assert.equal(store.load(), null);
assert.equal(storage.items.size, 0, 'an unreadable entry is discarded');
assert.equal(new CalibrationStore('ap230', fakeStorage(true)).save('cal.json', TEXT), false);
assert.equal(new CalibrationStore('ap230', null).load(), null);
console.log('PASS: calibration store per sensor');

// Status text names the frame each sensor uses, |B| and the reference.
assert.equal(statusText(SENSORS.vn100, null, null).badge, 'Off');
assert.equal(statusText(SENSORS.vn100, { name: 'cal.json', summary: null }, null).badge, 'Waiting');
assert.deepEqual(statusText(SENSORS.vn100, { name: 'cal.json', summary: null }, null, { state: 'failed', reason: 'no wheel' }),
  { badge: 'Cannot apply', detail: 'cal.json needs onyx, which failed to load (no wheel).' });
const calibration = { name: 'cal.json', text: TEXT, summary: SUMMARY };
const vnStatus = statusText(SENSORS.vn100, calibration, { enu: [0, 45000, 0], total: 45180.4 });
assert.equal(vnStatus.badge, 'Applied');
assert.match(vnStatus.detail, /cal\.json \(imu, fitted on 600 rows\) · rotated with the live yaw\/pitch\/roll/);
assert.match(vnStatus.detail, /\|B\| 45,180 nT \(reference 45,200 nT\)/);
assert.match(statusText(SENSORS.ap230, calibration, null).detail, /level, facing north.*waiting for data/);
assert.match(statusText(SENSORS.ap230, { ...calibration, summary: { ...SUMMARY, method: 'ellipsoid' } }, null).detail,
  /Ellipsoid fit: \|B\| is calibrated/);
console.log('PASS: status text');

// Sensor adapters only pick fields out of a sample.
assert.deepEqual(SENSORS.ap230.field([1, 0.1, 0.2, 0.3]), [0.1, 0.2, 0.3]);
assert.equal(SENSORS.ap230.field(null), null);
assert.deepEqual([SENSORS.vn100.field({ magnetic: [1, 2, 3] }), SENSORS.vn100.attitude({})], [[1, 2, 3], null]);

(async () => {
  // A saved calibration is restored (and summarized by onyx) when the panel is built.
  const changes = [], container = fakeContainer(), onyx = onyxStub(replies());
  const saved = fakeStorage();
  new CalibrationStore('vn100', saved).save('saved.json', TEXT);
  const panel = new LiveCalibrationPanel(container, 'vn100', value => changes.push(value), saved, onyx);
  assert.equal(panel.calibration.name, 'saved.json');
  assert.deepEqual(panel.calibration.summary, SUMMARY);
  assert.equal(container.elements['[role=status]'].textContent, 'Applied');
  assert.equal(container.elements.button.disabled, false);
  // applyAll sends one batch of gauss fields and yaw/pitch/roll to onyx.
  const samples = [{ magnetic: [0.45, 0, 0], attitude: [0, 0, 0] }, { magnetic: null, attitude: [1, 2, 3] }];
  assert.deepEqual(panel.applyAll(samples), [{ enu: [0, 45000, 0], total: 45000 }, null]);
  assert.deepEqual(onyx.named('calibrate_live').at(-1), { text: TEXT, unit: 'gauss', fields: [[0.45, 0, 0], null],
    attitudes: [[0, 0, 0], [1, 2, 3]] });
  assert.deepEqual(panel.apply(samples[0]).enu, [0, 45000, 0]);
  assert.deepEqual(panel.applyAll([]), []);
  panel.showResult({ enu: [0, 45000, 0], total: 45000 });
  assert.match(container.elements['.pose-caption'].textContent, /\|B\| 45,000 nT/);

  // Remove clears the calibration, its storage and disables Remove.
  container.elements.button.fire('click');
  assert.equal(changes.at(-1), null);
  assert.equal(panel.apply(samples[0]), null);
  assert.equal(saved.items.size, 0);
  assert.equal(container.elements['[role=status]'].textContent, 'Off');
  assert.equal(container.elements.button.disabled, true);

  // Opening a file applies and saves it; onyx's refusal leaves the panel unchanged with its reason.
  await panel.open(file('new.json', TEXT));
  assert.equal(changes.at(-1).name, 'new.json');
  assert.equal(JSON.parse(saved.items.get('live-calibration-vn100')).name, 'new.json');
  await panel.open(file('broken.json', '{"format":"other"}'));
  assert.match(container.elements['[role=alert]'].textContent, /Cannot open broken.json: not an onyx/);
  assert.equal(panel.calibration.name, 'new.json');
  const count = changes.length;
  await panel.open(undefined);
  assert.equal(changes.length, count);

  // The file input opens the chosen file and is reset so the same file can be chosen again.
  const input = container.elements.input;
  input.files = [file('picked.json', TEXT)]; input.value = 'C:\\fakepath\\picked.json';
  input.fire('change');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(panel.calibration.name, 'picked.json');
  assert.equal(input.value, '');

  // When the browser refuses to save, the calibration still applies to this page.
  const refusing = new LiveCalibrationPanel(fakeContainer(), 'ap230', () => {}, fakeStorage(true), onyxStub(replies()));
  await refusing.open(file('cal.json', TEXT));
  assert.equal(refusing.calibration.name, 'cal.json');
  console.log('PASS: panel open, apply, remove and restore');

  // Before onyx loads: a saved file waits, opening says to retry, nothing is calibrated; onyx then applies it.
  const later = onyxStub(replies(), { ready: false }), waiting = fakeStorage(), box = fakeContainer(), seen = [];
  new CalibrationStore('ap230', waiting).save('saved.json', TEXT);
  const pending = new LiveCalibrationPanel(box, 'ap230', value => seen.push(value), waiting, later);
  assert.equal(box.elements['[role=status]'].textContent, 'Waiting');
  assert.deepEqual(pending.applyAll([[1, 0.1, 0.2, 0.3]]), [null]);
  await pending.open(file('other.json', TEXT));
  assert.match(box.elements['[role=alert]'].textContent, /onyx has not loaded yet/);
  later.set('ready');
  assert.deepEqual([pending.calibration.summary, box.elements['[role=status]'].textContent], [SUMMARY, 'Applied']);
  // If onyx fails instead, the saved file says it cannot be applied rather than waiting forever.
  const broken = onyxStub(replies(), { ready: false }), brokenBox = fakeContainer(), kept = fakeStorage();
  new CalibrationStore('ap230', kept).save('saved.json', TEXT);
  new LiveCalibrationPanel(brokenBox, 'ap230', () => {}, kept, broken);
  broken.set('failed');
  assert.equal(brokenBox.elements['[role=status]'].textContent, 'Cannot apply');
  // A saved file onyx rejects is removed with the reason.
  const bad = fakeStorage(), badBox = fakeContainer();
  new CalibrationStore('vn100', bad).save('old.json', '{"format":"old"}');
  const rejected = new LiveCalibrationPanel(badBox, 'vn100', () => {}, bad, onyxStub(replies()));
  assert.equal(rejected.calibration, null);
  assert.match(badBox.elements['[role=alert]'].textContent, /Removed old.json: not an onyx/);
  assert.equal(bad.items.size, 0);
  console.log('PASS: panel before onyx loads and stored files onyx rejects');
})().catch(error => { console.error(error); process.exitCode = 1; });
