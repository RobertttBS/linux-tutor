#!/usr/bin/env node
// Check emitted code-walkthrough pages.
//   node check.js <page.html> [more.html ...]
// For each page:
//   - structure: every step has a known function/line (or is a concept step on an intro page), lane in range,
//     exec is known, ask has an answer, panels are allowed for the page kind, grid/diagram/ds snapshots are well formed
//     and diagram snapshots only name elements of the layout that the panel shows
//   - Feynman layers: a page with gist has a simple on every step, simple has no <code>, an analogy names its limit;
//     long gist/simple sentences are noted; a drill step's simple and the step it lands on (or that page's gist) should tell the same thing
//     (the tiers are one ladder) — a low overlap is a warning
//   - cites: every cite's substring is still on its line (moved = warning, gone = error)
//   - links: `up`, `link` and `drill` targets exist; #N is within the target's steps; a drill's step still has its short label;
//     a pending drill whose page now exists means the build order is wrong
//   - staleness: every source line embedded in the page still matches the file on disk, and the .config (if any) is unchanged
// Exit code 1 if any page has a problem.
'use strict';
const fs = require('fs');
const path = require('path');
const { readTrace, layoutIndex, diagramErrors, dsErrors, layerErrors, lengthWarnings, similarity, sha1, EXEC } = require('./gen-lib.js');
// below this overlap a drill step's simple and the step it lands on probably say different things
const LADDER_MIN = 0.3;  // measured: matching pairs 0.4-0.9, unrelated pairs ~0

const strip = h => String(h || '').replace(/<[^>]*>/g, '');

function checkPage(file) {
  const errs = [], warns = [], infos = [];
  let D;
  try { D = readTrace(file); } catch (e) { return { ok: false, line: `${file}: ${e.message}`, errs: [], warns: [], infos: [] }; }
  const dir = path.dirname(path.resolve(file));
  const kind = D.kind || 'detail';
  const idx = {};
  for (const p of D.panels) {
    if (p.type === 'grid' && kind !== 'detail') errs.push(`panel "${p.id}": grid panel on a ${kind} page`);
    if (p.type === 'kv' && kind === 'overview') errs.push(`panel "${p.id}": kv panel on an overview page`);
    if (p.type === 'diagram') { try { idx[p.id] = layoutIndex(p.layout, p.show, `panel "${p.id}"`); } catch (e) { errs.push(e.message); } }
  }
  if (kind === 'intro' && D.panels.filter(p => p.type === 'kv').length > 1) errs.push('an intro page may have only one kv panel');
  const used = new Set();
  const checkHref = (at, href, short) => {
    if (!href || /^[a-z]+:/i.test(href)) return;
    const [f, h] = href.split('#');
    const target = path.join(dir, f);
    if (!fs.existsSync(target)) { errs.push(`${at}: link target ${f} does not exist`); return; }
    if (!h) return;
    try {
      const T = readTrace(target), n = T.steps.length;
      if (!(+h >= 1 && +h <= n)) errs.push(`${at}: link ${href} is outside 1..${n}`);
      else if (short && T.steps[+h - 1].short !== short) errs.push(`${at}: ${href} is no longer the step "${short}" — regenerate this page after its drill-down`);
    } catch (e) { errs.push(`${at}: ${e.message}`); }
  };

  // tiers as one ladder: the page a step drills into should open with the same idea, in one sentence
  const ladder = (at, s) => {
    if (!s.simple) return;
    const [f, h] = s.drill.href.split('#');
    let T; try { T = readTrace(path.join(dir, f)); } catch (e) { return; }
    if (!T.meta.gist) { warns.push(`${at}: drills into ${f}, which has no Feynman layers yet (no gist)`); return; }
    // the step the drill lands on should say the same thing in more detail; the page gist counts too
    const land = T.steps[+h - 1];
    const r = Math.max(similarity(s.simple, T.meta.gist), land && land.simple ? similarity(s.simple, land.simple) : 0);
    if (r < LADDER_MIN) warns.push(`${at}: its simple shares little with ${s.drill.href} (${r.toFixed(2)} < ${LADDER_MIN}) — ` +
      `the step it drills into should open with the idea this step promised:\n        here:  ${strip(s.simple)}\n        there: ${strip(land && land.simple || T.meta.gist)}`);
  };
  // same encoding as the generator used; pages built before it was recorded were read as latin1
  const enc = D.meta.encoding || 'latin1';
  const srcCache = {};
  const real = p => path.resolve(__dirname, '..', '..', '..', p); // apps/ 存的是相對路徑
  const srcLines = abs => (srcCache[abs] ??= fs.existsSync(real(abs)) ? fs.readFileSync(real(abs), enc).split(/\r?\n/) : null);
  let cites = 0;

  D.steps.forEach((s, i) => {
    const at = `step ${i + 1}${s.short ? ` (${s.short})` : ''}`;
    if (!EXEC.includes(s.exec)) errs.push(`${at}: unknown exec "${s.exec}"`);
    if (s.exec === 'concept' && kind !== 'intro') errs.push(`${at}: concept step on a ${kind} page`);
    if (s.fn == null) { if (s.exec !== 'concept') errs.push(`${at}: no source anchor (only concept steps may have none)`); }
    else {
      const F = D.fns[s.fn];
      if (!F) errs.push(`${at}: unknown function key ${s.fn}`);
      else if (!(s.line in F.lines)) errs.push(`${at}: line ${s.line} is not in the embedded code of ${F.name}`);
      else if (F.off.includes(s.line)) errs.push(`${at}: line ${s.line} is greyed out (not compiled)`);
    }
    if (D.lanes && !(s.lane >= 0 && s.lane < D.lanes.length)) errs.push(`${at}: lane ${s.lane} out of range`);
    if (!s.text) errs.push(`${at}: empty text`);
    for (const e of layerErrors(s)) errs.push(`${at}: ${e}`);
    for (const c of s.cite || []) {
      const L = srcLines(c.abs);
      if (!L) { warns.push(`${at}: cite source not found, not checked: ${c.abs}`); continue; }
      cites++;
      const has = enc === 'latin1' ? Buffer.from(c.has, 'utf8').toString('latin1') : c.has;
      if ((L[c.line - 1] || '').includes(has)) continue;
      const now = L.findIndex(l => l.includes(has));
      if (now < 0) errs.push(`${at}: cite "${c.has}" is no longer in ${c.file} — the claim it backs may be out of date`);
      else warns.push(`${at}: cite "${c.has}" moved ${c.file}:${c.line} → ${now + 1} — regenerate the page`);
    }
    if (s.ask && !s.answer) errs.push(`${at}: ask without answer`);
    if (s.answer && !s.ask) errs.push(`${at}: answer without ask`);
    for (const p of D.panels) {
      const d = s.P[p.id];
      if (!d) continue;
      used.add(p.id);
      if (p.type === 'grid' && !Array.isArray(d.rows)) errs.push(`${at}: grid panel "${p.id}" snapshot has no rows`);
      if (p.type === 'ds') for (const e of dsErrors(d)) errs.push(`${at}: ds "${p.id}": ${e}`);
      if (p.type === 'diagram' && idx[p.id]) for (const e of diagramErrors(p, d, idx[p.id])) errs.push(`${at}: diagram "${p.id}": ${e}`);
    }
    for (const id of Object.keys(s.P)) if (!D.panels.some(p => p.id === id)) errs.push(`${at}: snapshot for unknown panel "${id}"`);
    if (s.link) checkHref(at, s.link.href);
    if (i === 0 && D.meta.up) checkHref(at, D.meta.up.href);
    if (s.drill) {
      if (s.drill.href) { checkHref(`${at} drill`, s.drill.href, s.drill.short); ladder(at, s); }
      else if (fs.existsSync(path.join(dir, s.drill.page))) errs.push(`${at}: drill "${s.drill.label}" is pending but ${s.drill.page} exists now — regenerate this page (drill-downs build first)`);
      else infos.push(`drill pending: "${s.drill.label}" → ${s.drill.page} / ${s.drill.short}`);
    }
  });
  const layered = D.steps.filter(s => s.simple).length;
  if (!layered) warns.push('no Feynman layers: steps have no {simple} and the page has no gist (see references/teaching.md)');
  else {
    if (layered < D.steps.length) errs.push(`Feynman layers: ${D.steps.length - layered} step(s) have no simple`);
    if (!D.meta.gist) errs.push('Feynman layers: page has no gist');
    for (const w of lengthWarnings(D.meta.gist, D.steps)) warns.push(w);
  }
  for (const p of D.panels) if (!used.has(p.id)) warns.push(`panel "${p.id}" has no snapshot on any step`);

  let stale = 0, checked = 0;
  for (const F of Object.values(D.fns)) {
    if (!fs.existsSync(real(F.abs))) { warns.push(`source not found, staleness not checked: ${F.abs}`); continue; }
    const cur = fs.readFileSync(real(F.abs), enc).split(/\r?\n/);
    for (const [n, text] of Object.entries(F.lines)) {
      checked++;
      if ((cur[n - 1] || '').replace(/\t/g, '    ') !== text) { if (stale++ < 3) errs.push(`stale: ${F.file}:${n} no longer matches the page`); }
    }
  }
  if (stale > 3) errs.push(`stale: ${stale} embedded source lines differ in total — regenerate the page`);
  const C = D.meta.config;
  if (C) {
    const cfgPath = path.resolve(__dirname, '..', '..', '..', C.path);
    if (!fs.existsSync(cfgPath)) warns.push(`.config not found, greying not re-checked: ${C.path}`);
    else if (sha1(cfgPath) !== C.hash) errs.push(`stale: ${C.path} changed since the page was generated — regenerate (greyed #if blocks may differ)`);
  }

  const cnt = D.meta.count || { run: D.steps.filter(s => s.exec === 'run').length };
  const line = `${path.basename(file)}: ${kind}, ${D.steps.length} steps (${EXEC.filter(e => cnt[e]).map(e => `${e}=${cnt[e]}`).join(', ')}), ` +
    `${Object.keys(D.fns).length} functions, ${checked} source lines${cites ? ` + ${cites} cites` : ''} checked${C ? ', .config' : ''}, ` +
    `${D.meta.branch}@${D.meta.commit}${D.meta.dirty.length ? ' +dirty' : ''} — ${errs.length ? 'FAIL' : 'ok'}`;
  return { ok: !errs.length, line, errs, warns, infos };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args.length) { console.log('usage: node check.js <page.html> [...]'); process.exit(2); }
  let bad = 0;
  for (const file of args) {
    const r = checkPage(file);
    console.log(r.line);
    r.infos.forEach(w => console.log('  info: ' + w));
    r.warns.forEach(w => console.log('  warn: ' + w));
    r.errs.forEach(e => console.log('  ' + e));
    if (!r.ok) bad++;
  }
  process.exit(bad ? 1 : 0);
}
module.exports = { checkPage };
