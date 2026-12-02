/* A stand-in for window.Onyx in the browser tests. Pages only pass data to onyx and draw
   what it returns, so these tests give canned replies by call name and check the calls a
   page makes and what it draws; onyx's own math is tested in terrasight-simulations-and-algorithms, and
   tests/browser/onyx/onyx_runtime_integration.cjs runs the real onyx under Pyodide.
   A reply may be a value or a function of the call's arguments (canned, never math). */
function onyxStub(replies = {}, { ready = true } = {}) {
  const listeners = new Set();
  const stub = {
    state: ready ? 'ready' : 'loading', calls: [],
    get ready() { return this.state === 'ready'; },
    call(name, args = {}) {
      stub.calls.push([name, JSON.parse(JSON.stringify(args))]);
      if (!(name in replies)) throw new Error(`no stub reply for ${name}`);
      const reply = replies[name];
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply(args) : JSON.parse(JSON.stringify(reply));
    },
    tryCall(name, args, fallback = null) {
      if (!stub.ready) return fallback;
      try { return stub.call(name, args); } catch { return fallback; }
    },
    subscribe(listener) { listeners.add(listener); listener(stub); return () => listeners.delete(listener); },
    set(state) { stub.state = state; for (const listener of listeners) listener(stub); },
    named(name) { return stub.calls.filter(call => call[0] === name).map(call => call[1]); },
  };
  return stub;
}
module.exports = { onyxStub };
if (require.main === module) {
  const stub = onyxStub({ echo: args => args.value, fixed: { a: 1 }, broken: new Error('bad') });
  const assert = require('node:assert/strict');
  assert.equal(stub.call('echo', { value: 3 }), 3);
  assert.deepEqual(stub.tryCall('fixed', {}), { a: 1 });
  assert.equal(stub.tryCall('broken', {}, 'fallback'), 'fallback');
  assert.throws(() => stub.call('missing'), /no stub reply/);
  stub.set('loading');
  assert.equal(stub.tryCall('fixed', {}, null), null);
  assert.deepEqual(stub.named('echo'), [{ value: 3 }]);
  console.log('PASS: onyx stub');
}
