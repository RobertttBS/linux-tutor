#!/usr/bin/env node
// Build every page of one codeviz topic folder, then check them all.
//   node build.js <topic folder> [--notes]
// The folder holds build.json:  { "generators": ["gen-a.js", "gen-b.js", "gen-overview.js", "gen-intro.js"] }
// Generators run in the listed order — drill-down (detail) pages first, then the overview, then the intro —
// because a page resolves its links and drills against pages that are already emitted.
// Afterwards check.js runs on every code-walkthrough page in the folder. Exit code 1 on the first generator failure
// (naming it) or if any page fails its check.
// --notes also writes <topic>/notes.md: the 淺 layer of every page (gist + one sentence per step) as a plain outline,
// for review notes. It quotes the pages, so it stays wherever the pages are allowed to be.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkPage } = require('./check.js');
const { readTrace } = require('./gen-lib.js');

// The 淺 layer of all pages as one Markdown outline: intro, overview, then detail pages.
function notes(pages) {
  const plain = h => String(h || '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const order = { intro: 0, overview: 1, detail: 2 };
  const all = pages.map(f => ({ f, D: readTrace(path.join(dir, f)) }));
  // detail pages in the order the overview (then the intro) first points at them; the rest by name
  const seen = [];
  for (const k of ['overview', 'intro']) for (const { D } of all.filter(x => x.D.kind === k))
    for (const s of D.steps) for (const href of [s.drill && s.drill.href, s.link && s.link.href]) {
      const f = href && href.split('#')[0];
      if (f && !seen.includes(f)) seen.push(f);
    }
  const rank = f => (seen.includes(f) ? seen.indexOf(f) : seen.length);
  all.sort((a, b) => (order[a.D.kind || 'detail'] - order[b.D.kind || 'detail']) || (rank(a.f) - rank(b.f)) || a.f.localeCompare(b.f));
  let md = `# ${path.basename(dir)}\n\n`;
  for (const { f, D } of all) {
    md += `## [${plain(D.title) || f}](${f})\n\n`;
    if (!D.meta.gist) { md += '_（這頁還沒有分層）_\n\n'; continue; }
    md += `> ${plain(D.meta.gist)}\n\n`;
    let ph = null;
    D.steps.forEach((s, i) => {
      if (s.ph && s.ph !== ph) { md += `${ph === null ? '' : '\n'}### ${plain(s.ph)}\n\n`; ph = s.ph; }
      md += `${i + 1}. ${s.short ? `**${plain(s.short)}**：` : ''}${plain(s.simple)}\n`;
      if (s.analogy) md += `   - 類比：${plain(s.analogy.text)}（不像的地方：${plain(s.analogy.limit)}）\n`;
    });
    md += '\n';
  }
  return md;
}

const argv = process.argv.slice(2);
const wantNotes = argv.includes('--notes');
const dir = path.resolve(argv.find(a => !a.startsWith('--')) || '.');
const cfgFile = path.join(dir, 'build.json');
if (!fs.existsSync(cfgFile)) { console.log(`build: ${cfgFile} not found\nusage: node build.js <topic folder containing build.json>`); process.exit(2); }
let cfg;
try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (e) { console.log(`build: ${cfgFile}: ${e.message}`); process.exit(2); }
const gens = cfg.generators || [];
if (!gens.length) { console.log('build: build.json lists no generators'); process.exit(2); }

for (const g of gens) {
  const f = path.join(dir, g);
  if (!fs.existsSync(f)) { console.log(`build: FAIL — ${g} does not exist`); process.exit(1); }
  const r = spawnSync(process.execPath, [f], { cwd: dir, encoding: 'utf8' });
  process.stdout.write((r.stdout || '').replace(/^/gm, `  [${g}] `).replace(/\s*\[[^\]]*\] $/, '\n'));
  if (r.status !== 0) {
    process.stdout.write((r.stderr || '').split('\n').slice(0, 12).map(l => `  [${g}] ${l}`).join('\n') + '\n');
    console.log(`build: FAIL — ${g} exited with ${r.status}`);
    process.exit(1);
  }
}

const pages = fs.readdirSync(dir).filter(f => f.endsWith('.html')).filter(f => /const D = \{/.test(fs.readFileSync(path.join(dir, f), 'utf8').slice(0, 200000)));
let bad = 0;
console.log(`check: ${pages.length} pages`);
for (const p of pages) {
  const r = checkPage(path.join(dir, p));
  console.log('  ' + r.line);
  r.infos.forEach(w => console.log('    info: ' + w));
  r.warns.forEach(w => console.log('    warn: ' + w));
  r.errs.forEach(e => console.log('    ' + e));
  if (!r.ok) bad++;
}
if (wantNotes) { fs.writeFileSync(path.join(dir, 'notes.md'), notes(pages)); console.log(`notes: ${path.join(dir, 'notes.md')}`); }
console.log(bad ? `build: FAIL — ${bad} page(s) failed the check` : 'build: ok');
process.exit(bad ? 1 : 0);
