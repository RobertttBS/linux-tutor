'use strict';
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// flags 取自 builds/b1/.config（B1 量測用的 build）。
module.exports = lib.project({
  root: '/Volumes/LinuxSrc/linux',
  config: path.resolve(__dirname, '../../builds/b1/.config'),
  encoding: 'utf8',
});
