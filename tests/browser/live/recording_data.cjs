/* Recording boundaries, raw values kept as received, missing blocks, the size bound and what
   is handed to onyx (instruments.telemetry_recording builds the file; onyx is a stub here). */
const assert=require('node:assert/strict'),vm=require('node:vm');
const {runWebScript}=require('../web_files.cjs');
const {onyxStub}=require('../onyx_stub.cjs');
const window={};runWebScript('recording-data.js',vm.createContext({window,console,Date}));
const {Capture}=window.RecordingData;
const plain=value=>JSON.parse(JSON.stringify(value));  // objects from the vm realm compared as data
const imu={sequence:1,received_ms:1000050,attitude:[30,5,-2],magnetic:[.1,.2,.3],acceleration:[0,0,-9.8],angular_rate:[.01,.02,.03]};
const ap=new Capture('ap230',{now:1000000});
ap.receiveIMU({session:'a',status:'live',samples:[imu]});
ap.receive({ap:{status:'live',stream_id:1,count:10,samples_start_count:10,samples:[[999.9,.01,.02,.03]]}});
const message={ap:{status:'live',stream_id:1,count:12,samples_start_count:11,samples:[[1000.05,.03,.04,.12],[1001,.05,.06,.07]]}};
ap.receive(message);ap.receive(message);
assert.equal(ap.samples.length,2,'No historical rows or duplicate polls');
assert.deepEqual(plain(ap.samples[0]),{time:1000.05,sequence:11,magnetic_x_gauss:.03,magnetic_y_gauss:.04,magnetic_z_gauss:.12},'gauss kept as received');
assert.equal(ap.imu[0].angular_rate[2],.03,'All IMU groups retained');
ap.receive({ap:{...message.ap,stream_id:2}});
assert.match(ap.reason,/restarted/,'Do not mix acquisition epochs');
const onyx=onyxStub({recording_document:'{"format": "onyx-scan/1"}'});
assert.equal(ap.text(onyx),'{"format": "onyx-scan/1"}','the file text is onyx\'s');
const sent=onyx.named('recording_document')[0];
assert.deepEqual([sent.sensor,sent.started_ms,sent.samples.length,sent.imu.length,sent.missing_blocks],['ap230',1000000,2,1,0]);
assert.match(sent.stop_reason,/restarted/);
assert.throws(()=>ap.text(onyxStub({},{ready:false})),/onyx has not loaded yet/);
const mc=new Capture('mc95a',{now:1000000,settings:{gain:k=>k===0?10:1,sensitivity:()=>2}});
const channel=(k)=>({channel:k,label:`S${k+1}`,board_address:0,board_channel:k,
  latest:{t:5,duration_s:.1,ac_rms_V:.02,band_rms_V:.004,waveform_V:[-.1,.2]},spectrum:{peak_Hz:200}});
const em={status:'live',stream_id:3,sequence:1,age_s:.05,sample_rate_Hz:20,channels:[channel(0),channel(1)]};
mc.receive({mc:em},1000000);mc.receiveIMU({session:'a',status:'live',samples:[{...imu,received_ms:1000200}]});
mc.receive({mc:{...em,sequence:3}},1000200);
const row=mc.samples[0];
assert.deepEqual(plain([row.time,row.display_received_ms,row.pi_age_s]),[5,1000200,.05],'ADC time and receipt time kept apart');
assert.deepEqual([row.mc95a_s1_adc_ac_rms_V,row.mc95a_s1_adc_band_rms_V,row.mc95a_s1_gain,row.mc95a_s1_sensitivity_mV_mG,row.mc95a_s1_peak_Hz],
  [.02,.004,10,2,200],'ADC values and the settings in use, unconverted');
assert.equal(mc.waveforms[0].channels[0].adc_V[1],.2,'Raw ADC values unmodified');
assert.equal(mc.recording().missing_blocks,1,'Missing ADC blocks must be reported');
assert.equal(mc.recording().sensor,'mc95a');
assert.equal(Object.keys(row).some(k=>/Bx_re|Bx_im|field_rms_nT/.test(k)),false,'No fabricated phasor or conversion here');
const bounded=new Capture('ap230',{limit:1});
bounded.receive({ap:{...message.ap,count:10}});bounded.receive(message);
assert.equal(bounded.full,true);assert.equal(bounded.samples.length,0);
assert.equal(bounded.append(bounded.samples,{}),false,'Stop all buffers at the size bound');
module.exports={ap:ap.recording(),mc:mc.recording()};
if(require.main===module)console.log('PASS: recording boundaries, raw values, epochs, waveform fidelity, gaps and the onyx hand-off');
