'use strict';
const fs = require('fs');
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B3（Linux 7.4 87b69755cfd3，arm64）
const ROOT = '/Volumes/LinuxSrc/linux';
module.exports = lib.project({ root: ROOT, config: path.resolve(__dirname, '../../builds/b3/.config'), encoding: 'utf8' });
module.exports.VARIANT = 'Linux 7.4（87b69755cfd3），arm64，build B3（CONFIG_KVM、CONFIG_VIRTIO_BLK、CONFIG_VIRTIO_MMIO 開啟）';
// anchors 第三項：先找到這行之後再找。defs: { key: [file, 函式簽名開頭, 顯示名] }；anchors: { key: [fnKey, 函式內要找的文字] }
module.exports.code = function (T, defs, anchors) {
  const cache = {};
  const REPO = path.resolve(__dirname, '../..');
  const lines = f => cache[f] || (cache[f] = fs.readFileSync(path.join(f.startsWith('apps/') ? REPO : ROOT, f), 'utf8').split('\n'));
  const find = (f, t, from) => { const L = lines(f); for (let i = from - 1; i < L.length; i++) if (L[i].includes(t)) return i + 1; throw new Error(`no line "${t}" in ${f} after ${from}`); };
  const start = {};
  for (const [k, [file, sig, name, after]] of Object.entries(defs)) {
    start[k] = find(file, sig, after || 1);
    T.fn(k, { file, name, start: start[k] });
  }
  const A = {};
  for (const [k, [fk, text, after]] of Object.entries(anchors)) A[k] = [fk, find(defs[fk][0], text, after ? find(defs[fk][0], after, start[fk]) : start[fk]), text];
  T.anchors(A);
};
