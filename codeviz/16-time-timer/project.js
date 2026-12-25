'use strict';
const path = require('path');
const lib = require('../../tools/code-walkthrough/scripts/gen-lib.js');
// config: B1（Linux 7.4 87b69755cfd3，arm64，CONFIG_HZ=250）
module.exports = lib.project({
  root: '/Volumes/LinuxSrc/linux',
  config: path.resolve(__dirname, '../../builds/b1/.config'),
  encoding: 'utf8',
});
module.exports.VARIANT = 'Linux 7.4（87b69755cfd3），arm64，build B1（HZ=250）';
const fs = require('fs');
const src = f => fs.readFileSync('/Volumes/LinuxSrc/linux/' + f, 'utf8').split('\n');
module.exports.finder = f => {
  const L = src(f);
  return (t, from = 1) => { for (let i = from - 1; i < L.length; i++) if (L[i].includes(t)) return i + 1; throw new Error(`no line ${t} in ${f}`); };
};
