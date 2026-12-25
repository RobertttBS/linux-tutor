'use strict';
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B2（Linux 7.4 87b69755cfd3，arm64，CONFIG_KASAN_GENERIC=y、KASAN_INLINE=y）
module.exports = lib.project({
  root: '/Volumes/LinuxSrc/linux',
  config: path.resolve(__dirname, '../../builds/b2/.config'),
  encoding: 'utf8',
});
module.exports.VARIANT = 'Linux 7.4（87b69755cfd3），arm64，build B2；案例 module apps/ch26-kasan';
