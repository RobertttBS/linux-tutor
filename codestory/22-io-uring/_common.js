'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
exports.P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
exports.r = (id, t) => `<span data-ref="${id}">${t}</span>`;
exports.series = __dirname + '/series.json';
