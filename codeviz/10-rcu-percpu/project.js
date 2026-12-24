'use strict';
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B1（Linux 7.4 87b69755cfd3，arm64）。B1 沒開 CONFIG_SECURITY_YAMA，yama 只當原始碼範例。
module.exports = lib.project({
  root: '/Volumes/LinuxSrc/linux',
  config: path.resolve(__dirname, '../../builds/b1/.config'),
  encoding: 'utf8',
});
module.exports.dsWalk = lib.dsWalk;
module.exports.VARIANT = 'Linux 7.4（87b69755cfd3），arm64，build B1（PREEMPT_RCU）';
