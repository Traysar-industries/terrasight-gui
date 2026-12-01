'use strict';
/* Keep the telemetry this browser received while recording, exactly as received (AP230
   gauss; MC95A ADC values with the gain and sensitivity in use), plus the VN-100 samples.
   onyx (instruments.telemetry_recording, through window.Onyx) turns them into the
   downloadable onyx-scan/1 document: derived MC95A values and IMU association are onyx's.
   No hardware synchronization or phasors are invented. */
(() => {
  class Capture {
    constructor(sensor,options={}){
      this.sensor=sensor;this.started=options.now??Date.now();this.limit=options.limit??24*1024*1024;
      this.samples=[];this.imu=[];this.waveforms=[];this.bytes=0;this.gaps=0;this.full=false;
      this.imuSession=null;this.imuAfter=0;this.stream=null;this.after=0;
      this.settings=options.settings;this.reason='';
    }
    append(target,point){
      if(this.full)return false;
      const size=JSON.stringify(point).length*2;
      if(this.bytes+size>this.limit){this.full=true;this.reason='Size limit reached. Download this recording and start another.';return false;}
      this.bytes+=size;target.push(point);return true;
    }
    receiveIMU(data){
      if(!data||data.status!=='live')return;
      const points=data.session!==this.imuSession?(data.samples||[]).slice(-1):data.samples||[];
      if(data.session!==this.imuSession){this.imuSession=data.session;this.imuAfter=0;}
      for(const point of points)if(point.sequence>this.imuAfter){
        this.imuAfter=point.sequence;
        this.append(this.imu,{session:data.session,...point});
      }
    }
    receive(data,now=Date.now()){
      const value=this.sensor==='ap230'?data?.ap:data?.mc;
      if(!value||value.status!=='live'||this.full)return;
      if(this.stream!==null&&value.stream_id!==this.stream){this.reason='Acquisition restarted. Download this recording and start another.';return;}
      this.stream=value.stream_id;
      if(this.sensor==='ap230')this.receiveMagnetic(value);else this.receiveEM(value,now);
    }
    receiveMagnetic(value){
      // The first response establishes the cursor; historical display rows are excluded.
      if(!this.after){this.after=value.count;return;}
      const start=value.samples_start_count??value.count-value.samples.length+1;
      value.samples.forEach((row,k)=>{
        const count=start+k;if(count<=this.after)return;
        this.gaps+=Math.max(0,count-this.after-1);this.after=count;
        this.append(this.samples,{time:row[0],sequence:count,magnetic_x_gauss:row[1],magnetic_y_gauss:row[2],magnetic_z_gauss:row[3]});
      });
    }
    receiveEM(value,now){
      if(!this.after){this.after=value.sequence;return;}
      if(value.sequence<=this.after)return;
      this.gaps+=Math.max(0,value.sequence-this.after-1);this.after=value.sequence;
      // ADC t is seconds from its stream epoch, not Unix time. Keep both clocks explicit.
      const latest=value.channels[0]?.latest;if(!latest)return;
      const row={time:latest.t,sequence:value.sequence,display_received_ms:now,pi_age_s:value.age_s||0};
      const block={sequence:value.sequence,pi_elapsed_s:latest.t,sample_rate_Hz:value.sample_rate_Hz,channels:[]};
      for(const ch of value.channels){
        const p=ch.latest;if(!p)continue;
        const gain=this.settings.gain(ch.channel),sensitivity=this.settings.sensitivity(ch.channel),prefix=`mc95a_s${ch.channel+1}`;
        Object.assign(row,{[`${prefix}_adc_ac_rms_V`]:p.ac_rms_V,[`${prefix}_adc_band_rms_V`]:p.band_rms_V??null,
          [`${prefix}_gain`]:gain,[`${prefix}_sensitivity_mV_mG`]:sensitivity,[`${prefix}_peak_Hz`]:ch.spectrum?.peak_Hz??null});
        block.channels.push({label:ch.label,board_address:ch.board_address,board_channel:ch.board_channel,
          gain,sensitivity_mV_mG:sensitivity,duration_s:p.duration_s,adc_V:[...p.waveform_V]});
      }
      if(this.append(this.waveforms,block))this.append(this.samples,row);
    }
    /** What onyx needs to build the recording (instruments.telemetry_recording). */
    recording(){
      const sensor=this.sensor==='ap230'?'ap230':'mc95a';
      return {sensor,started_ms:this.started,samples:this.samples,imu:this.imu,waveforms:this.waveforms,
        missing_blocks:this.gaps,stop_reason:this.reason};
    }
    /** The downloadable JSON text, from onyx; throws when onyx is not loaded. */
    text(onyx=window.Onyx){
      if(!onyx?.ready)throw new Error('onyx has not loaded yet, so the recording cannot be saved. Keep this page open and try again.');
      return onyx.call('recording_document',this.recording());
    }
  }
  window.RecordingData={Capture};
})();
