#!/usr/bin/env node
// node build.js <topicDir> [chNN.js …]
// Runs the topic's chapter generators (all ch*.js in order, or only the ones named), rebuilds index.html from
// series.json, then runs check.js over every page. Stops at the first generator that fails.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { emitIndex } = require('./story-lib.js');

const dir = path.resolve(process.argv[2] || '.');
const only = process.argv.slice(3);
const seriesFile = path.join(dir, 'series.json');
if (!fs.existsSync(seriesFile)) { console.error(`${seriesFile} not found: write the outline (series.json) first`); process.exit(2); }

const gens = (only.length ? only : fs.readdirSync(dir).filter(f => /^ch\d+.*\.js$/.test(f)).sort());
for (const g of gens) {
  try { execFileSync(process.execPath, [path.join(dir, g)], { cwd: dir, stdio: 'inherit' }); }
  catch (e) { console.error(`\n${g} failed — fix it and rerun`); process.exit(1); }
}
// a chapter written in this run changes its neighbours' prev/next links: rerun those neighbours once
const { readPage, readSeries, pageName } = require('./story-lib.js');
const S = readSeries(seriesFile);
const stale = [];
for (const c of S.chapters) {
  const f = path.join(dir, pageName(c));
  if (!fs.existsSync(f)) continue;
  const D = readPage(f);
  if ([D.prev, D.nextCh].some(l => l && !l.ready && fs.existsSync(path.join(dir, l.href)))) {
    const g = fs.readdirSync(dir).find(x => new RegExp(`^ch0*${c.n}\\D.*\\.js$|^ch0*${c.n}\\.js$`).test(x));
    if (g) stale.push(g);
  }
}
for (const g of stale) {
  console.log(`(rebuilding ${g}: a neighbouring chapter now exists)`);
  try { execFileSync(process.execPath, [path.join(dir, g)], { cwd: dir, stdio: 'inherit' }); }
  catch (e) { console.error(`\n${g} failed — fix it and rerun`); process.exit(1); }
}
emitIndex(seriesFile);
try { execFileSync(process.execPath, [path.join(__dirname, 'check.js'), dir], { stdio: 'inherit' }); }
catch (e) { process.exit(1); }
