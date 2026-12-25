'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const root = '/Volumes/LinuxSrc/linux';
const P = S.project({ root, config: path.resolve(__dirname, '../../builds/b1/.config') });
module.exports = {
  P, series: __dirname + '/series.json',
  r: (id, t) => `<span data-ref="${id}">${t}</span>`,
};
// 回傳 code() 視窗（from 到 to）內所有多行註解的 skip。near 是 from 的大約行號。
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
