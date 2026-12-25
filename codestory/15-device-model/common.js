'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
module.exports = { P, r, series: __dirname + '/series.json' };
