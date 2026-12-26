#!/usr/bin/env node
// node check.js <topicDir>
// Re-checks emitted pages against the source tree and the outline:
//   - every code line shown still reads the same at the same line (moved → warn "regenerate", gone → fail)
//   - code lines inside anim/tree/timeline figures are still whole lines of the cited file (gone → fail)
//   - every cite substring is still on its line (moved → warn, gone → fail)
//   - code blocks of C/asm files balance #if/#endif and { } unless the title says 前半/節錄/片段 (warn)
//   - goal-first rules: chapter goal/done/verify; every section has goal, problem, result with proof, a goal title
//   - the .config used for greying #if blocks has not changed since the page was generated (changed → fail)
//   - series.json and the pages agree (written chapters exist, prev/next links resolve, no orphan pages)
// Exit 1 on any failure.
'use strict';
const fs = require('fs');
const path = require('path');
const { readSeries, readPage, pageName, storyErrors } = require('./story-lib.js');
const ANIM = require('./anim-lib.js');
const { sha1 } = require('../../code-walkthrough/scripts/gen-lib.js');

const dir = path.resolve(process.argv[2] || '.');
const S = readSeries(path.join(dir, 'series.json'));
let fail = 0, warn = 0;
const F = m => { fail++; console.log('  FAIL ' + m); };
const W = m => { warn++; console.log('  warn ' + m); };
const cache = {};
const real = p => path.resolve(__dirname, '..', '..', '..', p); // apps/ 存的是相對路徑
const lines = abs => (cache[abs] ??= fs.existsSync(real(abs)) ? fs.readFileSync(real(abs), 'utf8').split(/\r?\n/).map(l => l.replace(/\t/g, '    ')) : null);

// Balance of #if/#endif and braces over the lines a block shows (skipped gaps are not shown, so a skip that eats an #if leaves an orphan).
const PARTIAL = /前半|後半|節錄|片段|開頭|只列/;
function balance(b) {
  if (!/\.(c|h|S)$/.test(b.file) || PARTIAL.test(b.title || '')) return [];
  const out = [], isC = !/\.S$/.test(b.file);
  let pp = 0, br = 0, inCom = false;
  for (const l of b.lines) {
    if (!l.n) continue;
    const m = /^\s*#\s*(if|ifdef|ifndef|else|elif|endif)\b/.exec(l.t);
    if (m) {
      if (/^if/.test(m[1])) pp++;
      else if (m[1] === 'endif') { if (--pp < 0) { out.push(`orphan #endif at ${b.file}:${l.n}`); pp = 0; } }
      else if (pp === 0) out.push(`orphan #${m[1]} at ${b.file}:${l.n}`);
    }
    if (!isC) continue;
    let t = l.t, r = '';
    for (let i = 0; i < t.length; i++) {
      if (inCom) { if (t.startsWith('*/', i)) { inCom = false; i++; } continue; }
      if (t.startsWith('/*', i)) { inCom = true; i++; continue; }
      if (t.startsWith('//', i)) break;
      r += t[i];
    }
    r = r.replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/g, '');
    if (/^\s*#\s*(if|elif|include|error|warning)\b/.test(r)) continue; // directive text is not code
    for (const ch of r) if (ch === '{') br++; else if (ch === '}') br--;
  }
  if (pp > 0) out.push(`${pp} #if without #endif in ${b.file}:${b.start}-${b.end}`);
  if (br !== 0) out.push(`braces unbalanced (${br > 0 ? br + ' unclosed {' : -br + ' extra }'}) in ${b.file}:${b.start}-${b.end}`);
  return out;
}

const pages = fs.readdirSync(dir).filter(f => /^\d+-.*\.html$/.test(f)).sort();
const expected = new Set(S.chapters.map(pageName));
for (const p of pages) if (!expected.has(p)) W(`${p} is not in series.json (renamed slug? delete the old page)`);
for (const c of S.chapters) if (c.status === 'written' && !pages.includes(pageName(c))) F(`series.json says chapter ${c.n} is written but ${pageName(c)} is missing`);

for (const p of pages) {
  let D;
  try { D = readPage(path.join(dir, p)); } catch (e) { F(e.message); continue; }
  console.log(p);
  if (D.kind !== 'chapter') { F('not a chapter page'); continue; }
  for (const m of storyErrors(D)) F(m);
  for (const l of [D.prev, D.nextCh]) if (l && l.ready && !fs.existsSync(path.join(dir, l.href))) F(`link to ${l.href} is broken`);
  for (const l of [D.prev, D.nextCh]) if (l && !l.ready && fs.existsSync(path.join(dir, l.href))) W(`${l.href} exists now but this page shows it as not yet written — rebuild this chapter`);
  for (const l of [D.nav && D.nav.prev, D.nav && D.nav.next, ...((D.nav && D.nav.viz) || [])]) if (l && !fs.existsSync(path.join(dir, l.href))) F(`link to ${l.href} is broken`);
  for (const m of JSON.stringify(D).matchAll(/<a href=\\"(\.\.\/[^"\\]+)\\"/g)) if (!fs.existsSync(path.join(dir, m[1]))) F(`cross-chapter link ${m[1]} is broken`);
  for (const f of [...D.sections.flatMap(s => s.blocks).map(b => b.fig), D.verifyFig]) if (f && ANIM.TYPES.includes(f.type) && f.code) for (const m of ANIM.codeErrors(f, () => lines(f.code.abs))) F(`figure ${f.id}: ${m}`);
  D.sections.forEach((s, si) => s.blocks.forEach(b => {
    if (b.type === 'code') {
      const L = lines(b.abs);
      if (!L) { F(`§${si + 1} ${b.file}: file is gone`); return; }
      let moved = 0, gone = 0;
      for (const l of b.lines) {
        if (!l.n || L[l.n - 1] === l.t) continue;
        if (L.includes(l.t)) moved++; else gone++;
      }
      if (gone) F(`§${si + 1} ${b.title}: ${gone} shown line(s) no longer in ${b.file} — the explanation may be out of date; reread and regenerate`);
      else if (moved) W(`§${si + 1} ${b.title}: ${moved} line(s) moved in ${b.file} — regenerate`);
      for (const m of balance(b)) W(`§${si + 1} ${b.title}: ${m} — fix from/to/skip, or mark the title 前半/節錄`);
    }
    for (const c of b.cite || []) {
      const L = lines(c.abs);
      if (!L) { F(`cite ${c.file}: file is gone`); continue; }
      const has = c.has.replace(/\t/g, '    ');   // lines() 也把 tab 換成 4 格
      if ((L[c.line - 1] || '').includes(has)) continue;
      if (L.some(x => x.includes(has))) W(`cite "${c.has}" moved in ${c.file} — regenerate`);
      else F(`cite "${c.has}" no longer in ${c.file} (the claim it backs may be out of date)`);
    }
  }));
  const C = D.meta && D.meta.config;
  if (C) {
    if (!fs.existsSync(real(C.path))) W(`.config not found, greying not re-checked: ${C.path}`);
    else if (sha1(real(C.path)) !== C.hash) F(`stale: ${C.path} changed since the page was generated — regenerate (greyed #if blocks may differ)`);
  }
  if (D.meta && D.meta.dirty && D.meta.dirty.length) W(`generated from uncommitted files: ${D.meta.dirty.join(', ')}`);
}
console.log(`check: ${pages.length} page(s), ${fail} fail, ${warn} warn`);
process.exit(fail ? 1 : 0);
