/* Tests web/onyx/onyx-runtime.js with a fake Pyodide: the browser loader (script, runtime,
   numpy, manifest, wheel), call/tryCall replies and proxy clean-up, None to null, the state
   listeners, the banner, and iframes sharing the parent's runtime. The real runtime is run
   by onyx_runtime_integration.cjs. */
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { webFile, runWebScript } = require('../web_files.cjs');
const { OnyxRuntime, nullify, BANNER } = require(webFile('onyx-runtime.js'));
const flush = () => new Promise(resolve => setImmediate(resolve));
const report = console.error;  // the real logger, for failures while console.error is silenced

/** A PyProxy stand-in holding ``value``; records destroy(). */
function proxy(value, log) {
  return { toJs: options => { log.push(options); return value; }, destroy: () => log.push('destroyed') };
}
/** onyx's browser API stand-in: replies by name, as browser_api/onyx_api.py's API.call does. */
function fakeApi(log) {
  return { call(name, json) {
    log.push([name, JSON.parse(json)]);
    return proxy(name === 'bad' ? { error: 'onyx said no' } : { ok: { value: undefined, list: [1, undefined], typed: new Float64Array([1]) } }, log);
  } };
}

(async () => {
  // nullify turns Python None (undefined) into null, keeping typed arrays.
  assert.deepEqual(nullify({ a: undefined, b: [undefined, 2], c: { d: undefined } }), { a: null, b: [null, 2], c: { d: null } });
  const typed = new Float64Array([1, 2]);
  assert.equal(nullify({ t: typed }).t, typed);
  assert.equal(nullify(undefined), null);

  // A runtime that loads: calls go through the proxy, which is always destroyed.
  const log = [], states = [];
  const runtime = new OnyxRuntime(async () => ({ api: fakeApi(log), version: '1.2.3' }));
  assert.equal(runtime.state, 'loading');
  assert.match(runtime.bannerText(), /^Loading onyx/);
  assert.throws(() => runtime.call('x'), /onyx is not loaded/);
  assert.equal(runtime.tryCall('x', {}, 'fallback'), 'fallback');
  runtime.subscribe(r => states.push(r.state));
  await flush();
  assert.deepEqual([runtime.ready, runtime.version, states], [true, '1.2.3', ['loading', 'ready']]);
  assert.equal(runtime.bannerText(), '');
  const value = runtime.call('thing', { a: 1 });
  assert.deepEqual([value.value, value.list], [null, [1, null]]);
  assert.ok(value.typed instanceof Float64Array);
  assert.deepEqual(log[0], ['thing', { a: 1 }]);
  assert.equal(log[1].dict_converter, Object.fromEntries);
  assert.equal(log[2], 'destroyed');
  assert.throws(() => runtime.call('bad'), /onyx said no/);
  assert.equal(log.at(-1), 'destroyed', 'the proxy is destroyed after an error too');
  const quiet = console.error; console.error = () => {};
  assert.equal(runtime.tryCall('bad', {}, 'fallback'), 'fallback');

  // A runtime that fails says why; a throwing listener does not stop the others.
  const failed = new OnyxRuntime(async () => { throw new Error('no wheel'); });
  const seen = [];
  failed.subscribe(() => { throw new Error('listener bug'); });
  failed.subscribe(r => seen.push(r.state));
  await flush();
  console.error = quiet;
  assert.deepEqual([failed.state, seen], ['failed', ['loading', 'failed']]);
  assert.equal(failed.bannerText(), `${BANNER.failed} (no wheel)`);
  console.log('PASS: onyx runtime calls, errors, states and banner text');

  // In a page: the loader adds /pyodide.js, loads numpy, the wheel and the router the manifest names; the banner follows.
  const elements = [], fetched = [], unpacked = [], written = [];
  const element = tag => ({ tag, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; } });
  const pyodide = { loadPackage: async name => fetched.push(['package', name]), runPython: () => '/site-packages',
    unpackArchive: (data, format, options) => unpacked.push([data.length, format, options.extractDir]),
    FS: { writeFile: (file, text) => written.push([file, text]) },
    pyimport: name => (name === 'onyx_api' ? { API: fakeApi([]) } : null) };
  const page = { console, Uint8Array, JSON, Object, Array, Promise, Error, String, setTimeout,
    document: { readyState: 'complete', createElement: element, head: { append(script) { elements.push(script); page.loadPyodide = async options => { fetched.push(['runtime', options.indexURL]); return pyodide; }; script.onload(); } },
      body: { prepend(node) { elements.push(node); } } },
    fetch: async (url, options) => { fetched.push([url, options?.cache ?? null]);
      return url === '/onyx-wheel.json' ? { json: async () => ({ wheel: 'onyx_calibration-1.0.0-py3-none-any.whl', version: '1.0.0', api: 'onyx_api.py' }) }
        : url === '/onyx_api.py' ? { text: async () => 'API = None' } : { arrayBuffer: async () => new ArrayBuffer(3) }; } };
  page.window = page; page.parent = page;
  runWebScript('onyx-runtime.js', vm.createContext(page));
  const [script, banner] = elements;
  assert.equal(script.src, '/pyodide.js');
  assert.deepEqual([banner.className, banner.attributes.role, banner.hidden], ['onyx-banner', 'status', false]);
  assert.match(banner.textContent, /^Loading onyx/);
  for (let k = 0; k < 10; k++) await flush();
  assert.deepEqual(fetched, [['runtime', '/'], ['package', 'numpy'], ['/onyx-wheel.json', 'no-store'],
    ['/onyx_calibration-1.0.0-py3-none-any.whl', null], ['/onyx_api.py', 'no-store']]);
  assert.deepEqual(unpacked, [[3, 'wheel', '/site-packages']]);
  assert.deepEqual(written, [['/site-packages/onyx_api.py', 'API = None']]);
  assert.deepEqual([page.Onyx.ready, page.Onyx.version, banner.hidden], [true, '1.0.0', true]);

  // An iframe shares its parent's runtime instead of loading another one.
  const child = { console, document: { readyState: 'complete', createElement: element, body: { prepend() {} } }, parent: page };
  child.window = child;
  runWebScript('onyx-runtime.js', vm.createContext(child));
  assert.equal(child.Onyx, page.Onyx);

  // Without the runtime on the server the banner says onyx failed.
  const missing = { console, document: { readyState: 'loading', createElement: element, addEventListener(type, fn) { missing.start = fn; },
    head: { append(scriptTag) { scriptTag.onerror(); } }, body: { prepend(node) { missing.banner = node; } } } };
  missing.window = missing; missing.parent = missing;
  console.error = () => {};
  runWebScript('onyx-runtime.js', vm.createContext(missing));
  missing.start();
  await flush();
  console.error = quiet;
  assert.match(missing.banner.textContent, /onyx failed to load.*Pyodide runtime is not installed/);
  console.log('PASS: onyx runtime loader, banner and shared iframe runtime');
})().catch(error => { report(error); process.exitCode = 1; });
