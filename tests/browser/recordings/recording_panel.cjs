/* The recording panel's status line names a sensor that sent no data, and the recording keeps going. */
const assert = require('node:assert/strict'), vm = require('node:vm');
const { runWebScript } = require('../web_files.cjs');

/** A panel host whose buttons and status are found by data-record name. */
function host() {
  const parts = {};
  const part = name => (parts[name] ||= { name, disabled: false, textContent: '' });
  return { dataset: { sensor: 'ap230' }, set innerHTML(html) {}, querySelector: selector => part(selector.match(/"(\w+)"/)[1]), parts };
}

/** Run the panel against a recording state; returns the status text. */
function statusFor(state) {
  const element = host();
  let listener;
  const service = { state: () => state, live: () => true, subscribe: fn => { listener = fn; } };
  const window = { BenchRecording: service };
  runWebScript('recording-panel.js', vm.createContext({ window, document: { getElementById: () => element } }));
  listener();
  return element.parts.status.textContent;
}

const capture = (samples, imu) => ({ active: true, downloaded: false, capture: { samples: Array(samples).fill([]), imu: Array(imu).fill({}), gaps: 0 } });
assert.equal(statusFor(capture(3, 0)), 'Recording · 3 sensor rows · 0 IMU samples · 0 missed sensor blocks · No IMU (VN-100) data: recording without attitude');
assert.equal(statusFor(capture(3, 5)), 'Recording · 3 sensor rows · 5 IMU samples · 0 missed sensor blocks');
assert.equal(statusFor(capture(0, 0)), 'Recording · 0 sensor rows · 0 IMU samples · 0 missed sensor blocks', 'no warning before any sensor row');
console.log('PASS: recording status names a missing IMU and keeps recording');
