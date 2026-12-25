'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// 終端機輸出或信件內容，原樣顯示
const pre = s => `<pre style="white-space:pre;overflow-x:auto;font-size:13px;line-height:1.55;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:8px 0">${esc(s.replace(/^\n|\n$/g, ''))}</pre>`;
const DOC = 'Documentation/process/';
module.exports = { P, r, esc, pre, DOC, series: __dirname + '/series.json' };
