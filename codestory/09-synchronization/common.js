'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const root = '/Volumes/LinuxSrc/linux';
const mk = id => S.project({ root, config: path.resolve(__dirname, `../../builds/${id}/.config`) });
module.exports = {
  b1: () => mk('b1'), b2: () => mk('b2'),
  series: __dirname + '/series.json',
  r: (id, t) => `<span data-ref="${id}">${t}</span>`,
};
// 回傳 code() 視窗（from 那一行到 to 那一行）內所有多行註解的 skip。near 是 from 的大約行號。
module.exports.comments = (file, from, to, near) => {
  const L = require('fs').readFileSync(root + '/' + file, 'utf8').split('\n');
  let a = -1;
  L.forEach((l, i) => { if (l.includes(from) && (a < 0 || Math.abs(i + 1 - near) < Math.abs(a + 1 - near))) a = i; });
  const out = [];
  for (let i = a + 1; i < L.length && !L[i - 1].includes(to); i++) {
    if (L[i].trim() !== '/*') continue;
    let e = i;
    while (L[e].trim() !== '*/') e++;
    out.push(['/*', '*/', i + 1, e + 1]);
    i = e;
  }
  return out;
};
