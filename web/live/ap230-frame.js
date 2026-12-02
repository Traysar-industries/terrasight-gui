'use strict';
// TODO(onyx): temporary display-side fix. Move this rotation into terrasight-simulations
// (onyx, instruments.ap230) and delete this file; see todo.md.
/* Re-expresses AP230 readings in the IMU (VN-100) axes. The AP230 is mounted turned
   relative to the IMU: sensor X = -IMU Z, sensor Y = IMU Y, sensor Z = IMU X. So the
   IMU-frame reading is (sensor Z, sensor Y, -sensor X). Display only: the Pi, the
   recordings and the live calibration keep the sensor's own axes. */
(function(root){

class Ap230Frame{
  /** Row [time, x, y, z, ...] with x, y, z rotated into the IMU axes; other columns are kept. */
  static rowToImu(row){
    if(!Array.isArray(row)||row.length<4)return row;
    const [time,x,y,z,...rest]=row;
    return [time,z,y,-x,...rest];
  }

  /** Each row of ``rows`` rotated into the IMU axes. */
  static rowsToImu(rows){return rows.map(Ap230Frame.rowToImu);}
}

root.Ap230Frame=Ap230Frame;
})(window);
