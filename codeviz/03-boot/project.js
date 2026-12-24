'use strict';
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// build B1（87b69755cfd3）的 .config
module.exports = lib.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
