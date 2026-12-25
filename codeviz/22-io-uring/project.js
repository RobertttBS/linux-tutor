'use strict';
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B3（Linux 7.4 87b69755cfd3，arm64；IO_URING=y、EXT4=y、VIRTIO_BLK=y）
module.exports = lib.project({
  root: '/Volumes/LinuxSrc/linux',
  config: path.resolve(__dirname, '../../builds/b3/.config'),
  encoding: 'utf8',
});
module.exports.VARIANT = 'Linux 7.4（87b69755cfd3），arm64，build B3';
