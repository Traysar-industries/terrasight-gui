'use strict';
/* The Live Calibration panel of a live sensor view.

   onyx (calibration.live_calibration, through window.Onyx) checks the opened
   onyx-vector-calibration/1 file and calibrates the samples: this file only knows
   where each sensor keeps its raw field (gauss) and yaw/pitch/roll in a sample.
   CalibrationStore keeps the opened file per sensor in this browser's storage (per
   dashboard origin), so it survives reloads and reaches other tabs. The calibration
   only changes what this browser displays: acquisition, the Pi and recordings keep
   raw values. */
(function(root){

/** Where one sensor's samples hold the raw field and, when it has one, the attitude. */
const SENSORS={
  vn100:{key:'vn100',label:'VN-100',hasAttitude:true,field:sample=>sample?.magnetic??null,attitude:sample=>sample?.attitude??null},
  ap230:{key:'ap230',label:'AP230',hasAttitude:false,field:row=>Array.isArray(row)?row.slice(1,4):null,attitude:()=>null},
};

/** The saved calibration file of one sensor in a Storage-like object (localStorage). */
class CalibrationStore{
  constructor(sensorKey,storage){this.key=`live-calibration-${sensorKey}`;this.storage=storage;}

  /** The saved {name, text}, or null (an unreadable entry is discarded). */
  load(){
    try{
      const raw=this.storage?.getItem(this.key);
      if(!raw)return null;
      const {name,text}=JSON.parse(raw);
      return typeof name==='string'&&typeof text==='string'?{name,text,summary:null}:null;
    }catch{this.clear();return null;}
  }

  /** Save the calibration file ``name`` with JSON ``text``; false when storage refuses. */
  save(name,text){
    try{this.storage.setItem(this.key,JSON.stringify({name,text}));return true;}catch{return false;}
  }

  clear(){try{this.storage?.removeItem(this.key);}catch{}}
}

/** Status line text for ``calibration`` ({name, summary}) on ``sensor``, the latest ``result`` and the ``onyx`` runtime. */
function statusText(sensor,calibration,result,onyx=null){
  if(!calibration)return {badge:'Off',detail:`No calibration. Open an onyx calibration JSON (from the Calibration tab) to show the calibrated ${sensor.label} field east/north/up in nT. Raw values stay unchanged.`};
  const summary=calibration.summary;
  if(!summary&&onyx?.state==='failed')return {badge:'Cannot apply',detail:`${calibration.name} needs onyx, which failed to load${onyx.reason?` (${onyx.reason})`:''}.`};
  if(!summary)return {badge:'Waiting',detail:`${calibration.name} is applied as soon as onyx has loaded.`};
  const fitted=summary.sample_count?`, fitted on ${summary.sample_count.toLocaleString()} rows`:'';
  const frame=sensor.hasAttitude?'rotated with the live yaw/pitch/roll':'no attitude: sensor taken as level, facing north';
  const total=result?`|B| ${Math.round(result.total).toLocaleString()} nT`:'|B| waiting for data';
  const reference=summary.reference_nt?` (reference ${Math.round(summary.reference_nt).toLocaleString()} nT)`:'';
  const ellipsoid=summary.method==='ellipsoid'?' Ellipsoid fit: |B| is calibrated; components keep the sensor misalignment.':'';
  return {badge:'Applied',detail:`${calibration.name} (${summary.method}${fitted}) · ${frame} · ${total}${reference}.${ellipsoid}`};
}

class LiveCalibrationPanel{
  /** Build the panel in ``container``; ``onChange(calibration|null)`` runs on every change. */
  constructor(container,sensorKey,onChange,storage=safeStorage(),onyx=root.Onyx){
    this.sensor=SENSORS[sensorKey];this.onChange=onChange;this.onyx=onyx;
    this.store=new CalibrationStore(sensorKey,storage);
    this.calibration=this.store.load();this.result=null;
    container.innerHTML=`<div class="panel-head"><h2>Live Calibration</h2><span class="unit" role="status"></span></div>
      <div class="pose-controls"><label class="button file-button">Open Calibration…<input type="file" accept=".json,application/json" hidden></label>
      <button type="button">Remove Calibration</button></div>
      <p class="pose-caption"></p><p class="recording-error" role="alert"></p>`;
    this.badge=container.querySelector('[role=status]');this.detail=container.querySelector('.pose-caption');
    this.error=container.querySelector('[role=alert]');this.remove=container.querySelector('button');
    const input=container.querySelector('input');
    input.addEventListener('change',()=>{this.open(input.files[0]);input.value='';});
    this.remove.addEventListener('click',()=>this.set(null));
    root.addEventListener?.('storage',event=>{if(event.key===this.store.key)this.set(this.store.load(),false);});
    onyx?.subscribe(()=>{if(onyx.ready&&this.calibration&&!this.calibration.summary)this.set(this.calibration,false);else this.render();});
    this.render();
  }

  /** onyx's summary of calibration ``text``; throws with onyx's reason. */
  summarize(text){
    if(!this.onyx?.ready)throw new Error('onyx has not loaded yet; try again in a moment');
    return this.onyx.call('calibration_summary',{text});
  }

  /** Read a chosen calibration file, check it with onyx and apply it. */
  async open(file){
    if(!file)return;
    try{
      const text=await file.text(),summary=this.summarize(text);
      this.error.textContent=this.store.save(file.name,text)?'':'Applied for this page only: the browser did not allow saving it.';
      this.set({name:file.name,text,summary},false);
    }catch(error){this.error.textContent=`Cannot open ${file.name}: ${error.message}`;}
  }

  /** Make ``calibration`` (or null) current; ``persist`` also clears storage on removal. */
  set(calibration,persist=true){
    if(!calibration&&persist){this.store.clear();this.error.textContent='';}
    if(calibration&&!calibration.summary&&this.onyx?.ready){
      try{calibration={...calibration,summary:this.summarize(calibration.text)};}
      catch(error){this.error.textContent=`Removed ${calibration.name}: ${error.message}`;this.store.clear();calibration=null;}
    }
    this.calibration=calibration;this.result=null;this.render();this.onChange(calibration);
  }

  /** onyx's calibrated {enu, total} (nT) for every sample; null entries without a calibration or a value. */
  applyAll(samples){
    const none=samples.map(()=>null);
    if(!this.calibration?.summary||!samples.length)return none;
    const args={text:this.calibration.text,unit:'gauss',fields:samples.map(this.sensor.field),
      attitudes:this.sensor.hasAttitude?samples.map(this.sensor.attitude):null};
    return this.onyx.tryCall('calibrate_live',args,none);
  }

  /** ``applyAll`` of one sample. */
  apply(sample){return this.applyAll([sample])[0];}

  /** Show the latest calibrated result (or null) in the status line. */
  showResult(result){this.result=result;this.render();}

  render(){
    const {badge,detail}=statusText(this.sensor,this.calibration,this.result,this.onyx);
    this.badge.textContent=badge;this.detail.textContent=detail;this.remove.disabled=!this.calibration;
  }
}

/** localStorage, or null where the browser blocks it. */
function safeStorage(){try{return root.localStorage??null;}catch{return null;}}

const api={LiveCalibrationPanel,CalibrationStore,SENSORS,statusText};
root.LiveCalibrationPanel=api;
if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
