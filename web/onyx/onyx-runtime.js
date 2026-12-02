'use strict';
/* onyx in this page. All analysis (unit conversions, spectra views, live calibration,
   recordings, offline axis graphs) is onyx's (terrasight-simulations-and-algorithms); this file only loads it
   and passes calls through. It loads the Pyodide runtime and numpy, then the onyx wheel
   and this project's call router (browser_api/onyx_api.py) named by /onyx-wheel.json,
   all from this server (``python -m browser_setup`` puts them in web/vendor). Pages call
   ``Onyx.call(name, args)`` (synchronous once ready; throws with onyx's message) or
   ``Onyx.tryCall(name, args, fallback)``, and ``Onyx.subscribe`` to redraw when the
   state changes. Until onyx is ready, or if it fails, pages show raw values and the
   banner says why. Overview iframes share the parent page's instance through a view
   whose subscriptions end when the iframe unloads. */
(function(root){
const BANNER={loading:'Loading onyx… converted values appear when it is ready.',
  failed:'onyx failed to load: converted values unavailable.'};

/** None from Python arrives as undefined; make it null like JSON so pages test one value. */
function nullify(value){
  if(value===undefined)return null;
  if(Array.isArray(value))return value.map(nullify);
  if(value&&Object.getPrototypeOf(value)===Object.prototype){
    for(const key of Object.keys(value))value[key]=nullify(value[key]);
  }
  return value;
}

/** The server's response for ``path``; a missing file fails with the setup command to run. */
async function served(path,options){
  const response=await root.fetch(path,options);
  if(!response.ok)throw new Error(`${path} is not installed on this server (HTTP ${response.status}): run "python -m browser_setup"`);
  return response;
}

/** Load Pyodide, numpy, the onyx wheel and the router; resolve the router's ``onyx_api.API``. */
async function loadOnyx(){
  if(typeof root.loadPyodide!=='function')await new Promise((resolve,reject)=>{
    const script=root.document.createElement('script');script.src='/pyodide.js';
    script.onload=resolve;script.onerror=()=>reject(new Error('the Pyodide runtime is not installed on this server'));
    root.document.head.append(script);
  });
  const pyodide=await root.loadPyodide({indexURL:'/'});
  await pyodide.loadPackage('numpy');
  const manifest=await (await served('/onyx-wheel.json',{cache:'no-store'})).json();
  const wheel=await (await served('/'+manifest.wheel)).arrayBuffer();
  const purelib=pyodide.runPython("import sysconfig; sysconfig.get_paths()['purelib']");
  pyodide.unpackArchive(new Uint8Array(wheel),'wheel',{extractDir:purelib});
  if(!manifest.api)throw new Error('the onyx call router is missing: run "python -m browser_setup" again');
  const router=await (await served('/'+manifest.api,{cache:'no-store'})).text();
  pyodide.FS.writeFile(purelib+'/onyx_api.py',router);
  return {api:pyodide.pyimport('onyx_api').API,version:manifest.version};
}

class OnyxRuntime{
  /** Start loading with ``loader`` (an async function resolving {api, version}). */
  constructor(loader=loadOnyx){
    this.state='loading';this.reason='';this.version=null;this.api=null;this.listeners=new Set();
    loader().then(({api,version})=>{this.api=api;this.version=version;this.set('ready');},
      error=>{this.reason=String(error?.message||error);console.error('onyx:',error);this.set('failed');});
  }
  get ready(){return this.state==='ready';}
  set(state){this.state=state;for(const listener of this.listeners)this.notify(listener);}
  /** Run one listener; its error is logged, never passed on to onyx or the other listeners. */
  notify(listener){try{listener(this);}catch(error){console.error(error);}}
  /** Call onyx's ``name`` with ``args``; returns its value or throws with its message. */
  call(name,args={}){
    if(!this.api)throw new Error('onyx is not loaded');
    const proxy=this.api.call(name,JSON.stringify(args));
    try{
      const reply=proxy.toJs({dict_converter:Object.fromEntries,create_pyproxies:false});
      if(reply.error!==undefined)throw new Error(reply.error);
      return nullify(reply.ok);
    }finally{proxy.destroy();}
  }
  /** ``call``, or ``fallback`` when onyx is not ready or the call fails (logged). */
  tryCall(name,args,fallback=null){
    if(!this.ready)return fallback;
    try{return this.call(name,args);}catch(error){console.error(`onyx ${name}:`,error);return fallback;}
  }
  /** Run ``listener(runtime)`` now and on every state change; returns an unsubscribe function. */
  subscribe(listener){this.listeners.add(listener);this.notify(listener);return()=>this.listeners.delete(listener);}
  /** The banner text for the current state ('' when ready). */
  bannerText(){return this.ready?'':BANNER[this.state]+(this.reason?` (${this.reason})`:'');}
}

/** Show the runtime's state in a banner at the top of ``body``. */
function showBanner(runtime,body){
  if(!body)return;
  const banner=root.document.createElement('p');banner.className='onyx-banner';banner.setAttribute('role','status');
  body.prepend(banner);
  runtime.subscribe(()=>{banner.textContent=runtime.bannerText();banner.hidden=runtime.ready;});
}

/** The parent's ``runtime`` as seen by an iframe ``frame``: its subscriptions end when the frame unloads. */
function frameView(runtime,frame){
  const view=Object.create(runtime),removers=new Set();
  view.subscribe=listener=>{const remove=runtime.subscribe(listener);removers.add(remove);return()=>{removers.delete(remove);remove();};};
  frame.addEventListener?.('pagehide',()=>{for(const remove of removers)remove();removers.clear();});
  return view;
}

let shared=null;
try{if(root.parent&&root.parent!==root&&root.parent.Onyx)shared=root.parent.Onyx;}catch{}
const api={OnyxRuntime,nullify,BANNER};
root.OnyxRuntime=api;
if(typeof module!=='undefined')module.exports=api;
else{
  root.Onyx=shared?frameView(shared,root):new OnyxRuntime();
  const start=()=>showBanner(root.Onyx,root.document.body);
  if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',start);else start();
}
})(typeof window!=='undefined'?window:globalThis);
