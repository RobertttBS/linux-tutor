'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
exports.P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
exports.series = __dirname + '/series.json';
exports.r = (id, t) => `<span data-ref="${id}">${t}</span>`;
exports.CORE = 'kernel/sched/core.c';
exports.FAIR = 'kernel/sched/fair.c';
exports.SCHED = 'kernel/sched/sched.h';
