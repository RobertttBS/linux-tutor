'use strict';
const fs = require('fs');
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B3（Linux 7.4 87b69755cfd3，arm64）。本章的來源多是文件，不受 .config 影響。
const ROOT = '/Volumes/LinuxSrc/linux';
module.exports = lib.project({ root: ROOT, config: path.resolve(__dirname, '../../builds/b3/.config'), encoding: 'utf8' });
module.exports.VARIANT = 'Linux 7.4（87b69755cfd3）的 Documentation/process/ 與 scripts/';
// defs: { key: [file, 起始行上的文字, 顯示名, 行數] }；anchors: { key: [fnKey, 範圍內要找的文字] }
module.exports.code = function (T, defs, anchors) {
  const cache = {};
  const lines = f => cache[f] || (cache[f] = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n'));
  const find = (f, t, from) => { const L = lines(f); for (let i = from - 1; i < L.length; i++) if (L[i].includes(t)) return i + 1; throw new Error(`no line "${t}" in ${f} after ${from}`); };
  const start = {};
  for (const [k, [file, sig, name, len]] of Object.entries(defs)) {
    start[k] = find(file, sig, 1);
    T.fn(k, { file, name, start: start[k], end: start[k] + len - 1 });
  }
  const A = {};
  for (const [k, [fk, text]] of Object.entries(anchors)) A[k] = [fk, find(defs[fk][0], text, start[fk]), text];
  T.anchors(A);
};
