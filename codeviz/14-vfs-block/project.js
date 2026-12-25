'use strict';
const path = require('path');
const fs = require('fs');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B1（Linux 7.4 87b69755cfd3，arm64）
const ROOT = '/Volumes/LinuxSrc/linux';
const P = lib.project({ root: ROOT, config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const cache = {};
// 回傳 text 在 file 中、start 行之後第一次出現的行號
P.find = (file, text, start = 1) => {
  const L = cache[file] || (cache[file] = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n'));
  for (let i = start - 1; i < L.length; i++) if (L[i].includes(text)) return i + 1;
  throw new Error('找不到：' + file + ' ' + text);
};
P.dsWalk = lib.dsWalk;
P.VARIANT = 'Linux 7.4（87b69755cfd3），arm64，build B1';
module.exports = P;
