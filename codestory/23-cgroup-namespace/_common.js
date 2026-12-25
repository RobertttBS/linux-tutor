'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
module.exports = {
  r: (id, t) => `<span data-ref="${id}">${t}</span>`,
  chapter: n => P.chapter({ series: __dirname + '/series.json', n }),
};
