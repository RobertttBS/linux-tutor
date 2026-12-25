// code-story generator library: serialized, story-style HTML chapters about a code path.
//
//   const S = require('<skill>/scripts/story-lib.js');
//   const P = S.project({ root, config, flags, encoding });        // same options as code-walkthrough's project()
//   P.chapter({ series: __dirname + '/series.json', n: 1 })
//     .recall('上回說到…').section('問題？').p('…').code({...}).fig({...}).conclude('…').next('…').emit();
//
// Source access (snippet extraction, #if greying, cite resolution, git stamp) comes from code-walkthrough's
// gen-lib.js `source` API, so a code-story page is held to the same rules: every line shown is read from the real
// file when the page is generated, and check.js re-reads it later. See references/api.md.
'use strict';
const fs = require('fs');
const path = require('path');

function findGenLib() {
  const cands = [process.env.CODE_WALKTHROUGH_LIB, path.resolve(__dirname, '..', '..', 'code-walkthrough', 'scripts', 'gen-lib.js')].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  throw new Error('code-story needs the code-walkthrough skill installed next to it (…/skills/code-walkthrough/scripts/gen-lib.js) or CODE_WALKTHROUGH_LIB set to that file');
}
const GEN = require(findGenLib());
const ANIM = require('./anim-lib.js');
const TEMPLATE = path.resolve(__dirname, '..', 'assets', 'story.template.html');
const DATA_RE = /const D = (\{.*\});\r?\n\/\*__END__\*\//s;

const FIG_TYPES = ['memory', 'flow', 'chain', 'struct', 'table', 'queue', 'svg', ...ANIM.TYPES];
const NODE_KINDS = ['code', 'hook', 'hw', 'mem', 'stack', 'ok', 'bad', 'note'];
const EDGE_KINDS = ['call', 'data', 'drop', 'pass', 'redirect', 'back'];
const CLS = ['head', 'data', 'meta', 'free', 'tail', 'info', 'hot', 'ok', 'bad', 'dim'];
const ASIDE_KINDS = ['analogy', 'note', 'warn', 'think', 'deep'];   // deep = 「進階（可跳過）」, collapsed
const MAX_CODE_LINES = 45;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = html => String(html || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const textLen = html => String(html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '').length;

function readSeries(file) {
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!s.title || !Array.isArray(s.chapters) || !s.chapters.length) throw new Error(`${file}: needs {title, chapters:[…]}`);
  const seen = new Set();
  for (const c of s.chapters) {
    for (const k of ['n', 'slug', 'title']) if (c[k] == null || c[k] === '') throw new Error(`${file}: chapter ${c.n ?? '?'} has no ${k}`);
    if (!c.goal && !c.question) throw new Error(`${file}: chapter ${c.n} has no goal (本回總目標, one sentence)`);
    if (seen.has(c.n)) throw new Error(`${file}: chapter number ${c.n} used twice`);
    if (!/^[a-z0-9-]+$/.test(c.slug)) throw new Error(`${file}: chapter ${c.n} slug "${c.slug}" must be lowercase ASCII words joined by "-"`);
    seen.add(c.n);
  }
  s.chapters.sort((a, b) => a.n - b.n);
  return s;
}
const pageName = c => `${String(c.n).padStart(2, '0')}-${c.slug}.html`;

function readPage(file) {
  const m = fs.readFileSync(file, 'utf8').match(DATA_RE);
  if (!m) throw new Error(file + ': not a code-story page');
  return JSON.parse(m[1]);
}

// Links between series, worked out from the folder layout: codestory/<NN>-<slug>/ and codeviz/<NN>-<slug>/.
// a series counts as started once it has a written page; an outline-only folder gets no links
const started = d => fs.readdirSync(d).some(f => /^\d\d-.*\.html$/.test(f));
function seriesNav(dir) {
  const base = path.dirname(dir), me = path.basename(dir);
  const all = fs.readdirSync(base).filter(d => /^\d\d-/.test(d) && started(path.join(base, d)) || d === me).sort();
  const link = d => d && { title: readSeries(path.join(base, d, 'series.json')).title, href: `../${d}/index.html` };
  const vdir = path.join(base, '..', 'codeviz', me), order = ['intro.html', 'overview.html'];
  const rank = f => (order.includes(f) ? order.indexOf(f) : 9);
  const viz = !fs.existsSync(vdir) ? [] : fs.readdirSync(vdir).filter(f => f.endsWith('.html')).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(f => ({ title: plain((fs.readFileSync(path.join(vdir, f), 'utf8').match(/const D = \{.*?"title":"((?:[^"\\]|\\.)*)"/) || [])[1] || f), href: `../../codeviz/${me}/${f}` }));
  const i = all.indexOf(me);
  return { prev: link(all[i - 1]), next: link(all[i + 1]), viz };
}

// 「Ch4 第 5 回」「Ch4」 in prose becomes a link when that page exists; text inside <a> or <code> is left alone.
function xref(html, dir) {
  if (!html) return html;
  const base = path.dirname(dir), own = path.basename(dir).slice(0, 2);
  const target = (ch, n) => {
    const nn = String(ch).padStart(2, '0'), d = nn === own ? null : fs.readdirSync(base).find(x => x.startsWith(nn + '-'));
    if (!d || !started(path.join(base, d))) return null;
    const f = n == null ? 'index.html' : fs.readdirSync(path.join(base, d)).find(x => x.startsWith(String(n).padStart(2, '0') + '-') && x.endsWith('.html'));
    return f && fs.existsSync(path.join(base, d, f)) ? `../${d}/${f}` : null;
  };
  let hold = 0;
  return html.split(/(<[^>]+>)/).map(t => {
    if (/^<(a|code)\b/.test(t)) hold++; else if (/^<\/(a|code)>/.test(t)) hold--;
    if (hold || t.startsWith('<')) return t;
    return t.replace(/Ch(\d+)(?: 第 (\d+)(?:[–、-]\d+)* 回)?/g, (m, ch, n) => { const h = target(ch, n); return h ? `<a href="${h}">${m}</a>` : m; });
  }).join('');
}

function writePage(outFile, D) {
  // the player (30 KB) goes only into pages that have an anim/tree/timeline figure
  const figs = [...(D.sections || []).flatMap(s => s.blocks).map(b => b.fig), D.verifyFig, D.map].filter(Boolean);
  const player = figs.some(f => ANIM.TYPES.includes(f.type));
  const html = fs.readFileSync(TEMPLATE, 'utf8').replace('/*__PLAYER_CSS__*/', () => (player ? ANIM.css() : '')).replace('/*__PLAYER_JS__*/', () => (player ? ANIM.js() : ''))
    .replace('/*__DATA__*/null', () => JSON.stringify(D).replace(/</g, '\\u003c'));
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, html);
  return html.length;
}

// ---- figure validation: every element a reader can point at has an id; refs elsewhere must resolve to one ----
function figErrors(f) {
  const e = [], ids = [];
  const need = (o, where) => { if (!o || !o.id) e.push(`${where} needs an id`); else ids.push(o.id); };
  const cls = (c, where) => { if (c && !String(c).split(/\s+/).every(x => CLS.includes(x))) e.push(`${where}: class "${c}" (use ${CLS.join(' ')})`); };
  if (!FIG_TYPES.includes(f.type)) return { e: [`type "${f.type}" is not one of ${FIG_TYPES.join(', ')}`], ids };
  if (!f.id) e.push('figure needs an id');
  if (f.type === 'memory') {
    const states = f.states || [{ name: '', regions: f.regions, ptrs: f.ptrs, spans: f.spans }];
    if (!states.length) e.push('memory figure needs regions or states');
    const names = new Set();
    for (const st of states) {
      if (f.states && !st.name) e.push('every state needs a name');
      if (names.has(st.name)) e.push(`state "${st.name}" twice`); names.add(st.name);
      if (!Array.isArray(st.regions) || !st.regions.length) { e.push(`state "${st.name}": no regions`); continue; }
      const rid = new Set();
      for (const r of st.regions) { need(r, `region "${r.label}"`); rid.add(r.id); cls(r.cls, `region ${r.id}`); if (!(r.w > 0)) e.push(`region ${r.id}: w must be > 0 (relative width)`); }
      for (const p of st.ptrs || []) {
        need(p, `pointer "${p.label}"`);
        const [reg, edge] = String(p.at || '').split(':');
        if (!rid.has(reg)) e.push(`pointer ${p.id}: at "${p.at}" is not a region of state "${st.name}" (use "regionId" or "regionId:end")`);
        if (edge && edge !== 'end') e.push(`pointer ${p.id}: at "${p.at}" — only ":end" is allowed after the region id`);
      }
      const order = st.regions.map(r => r.id);
      for (const s of st.spans || []) {
        need(s, `span "${s.label}"`);
        if (!rid.has(s.from) || !rid.has(s.to)) e.push(`span ${s.id}: from/to must be region ids of state "${st.name}"`);
        else if (order.indexOf(s.to) < order.indexOf(s.from)) e.push(`span ${s.id}: "to" region comes before "from"`);
        if (s.side && !['top', 'bottom'].includes(s.side)) e.push(`span ${s.id}: side must be top or bottom`);
      }
    }
  } else if (f.type === 'flow') {
    const nid = new Set();
    for (const n of f.nodes || []) {
      need(n, `node "${n.label}"`); nid.add(n.id);
      if (n.kind && !NODE_KINDS.includes(n.kind)) e.push(`node ${n.id}: kind "${n.kind}" (use ${NODE_KINDS.join(' ')})`);
      if (!(Number.isInteger(n.col) && Number.isInteger(n.row))) e.push(`node ${n.id}: needs integer col and row`);
    }
    if (!nid.size) e.push('flow figure needs nodes');
    for (const x of f.edges || []) {
      if (!nid.has(x.from) || !nid.has(x.to)) e.push(`edge ${x.from}->${x.to}: unknown node`);
      if (x.kind && !EDGE_KINDS.includes(x.kind)) e.push(`edge ${x.from}->${x.to}: kind "${x.kind}" (use ${EDGE_KINDS.join(' ')})`);
      if (x.id) ids.push(x.id);
    }
  } else if (f.type === 'chain') {
    if (!Array.isArray(f.items) || !f.items.length) e.push('chain figure needs items');
    for (const it of f.items || []) { need(it, `chain item "${it.fn}"`); if (!it.fn) e.push(`chain item ${it.id}: needs fn`); cls(it.cls, `chain item ${it.id}`); }
  } else if (f.type === 'struct') {
    const list = f.structs || [{ id: f.sid || f.id + '-s', name: f.name, fields: f.fields }];
    for (const s of list) {
      if (!s.name) e.push('struct needs a name');
      if (!Array.isArray(s.fields) || !s.fields.length) e.push(`struct ${s.name}: needs fields`);
      for (const x of s.fields || []) { if (x.gap) continue; need(x, `field "${x.name}"`); cls(x.cls, `field ${x.id}`); }
    }
  } else if (f.type === 'table') {
    if (!Array.isArray(f.cols) || !Array.isArray(f.rows)) e.push('table figure needs cols and rows');
    for (const r of f.rows || []) {
      if (!Array.isArray(r.cells)) { e.push('table row needs {id?, cells:[…], cls?}'); continue; }
      if (r.cells.length !== f.cols.length) e.push(`table row ${r.id || ''}: ${r.cells.length} cells for ${f.cols.length} cols`);
      if (r.id) ids.push(r.id); cls(r.cls, `row ${r.id}`);
    }
  } else if (f.type === 'queue') {
    if (!Array.isArray(f.slots) || !f.slots.length) e.push('queue figure needs slots');
    for (const s of f.slots || []) { need(s, `slot "${s.label}"`); cls(s.cls, `slot ${s.id}`); }
    for (const p of f.ptrs || []) { need(p, `queue pointer "${p.label}"`); if (!(p.at >= 0 && p.at < (f.slots || []).length)) e.push(`queue pointer ${p.id}: at must be a slot index`); }
  } else if (ANIM.TYPES.includes(f.type)) {
    e.push(...ANIM.validate(f)); ids.push(...ANIM.refIds(f));
  } else if (f.type === 'svg') {
    if (!/^\s*<svg[\s>]/.test(f.svg || '')) e.push('svg figure needs {svg:"<svg …>…</svg>"}');
    if (/#[0-9a-f]{3,6}\b/i.test(f.svg || '')) e.push('svg figure: use var(--…) colours, not hex, so it works in dark mode');
    for (const m of String(f.svg || '').matchAll(/data-ref="([^"]+)"/g)) ids.push(...m[1].split(/\s+/));
  }
  return { e, ids };
}

// Goal-first rules, shared by emit() and check.js. D is a chapter page's data. Returns a list of problems.
// A section title names its goal; these patterns mean it names code instead (function, identifier, file).
const CODE_TITLE = [[/\w\s*\(/, 'a function call'], [/\b(?=\w*[a-z])\w+_\w+/, 'an identifier'], [/\.(c|h|S|s|ld|dts|py|js)\b/, 'a file name'], [/<code>/, 'code'], [/[？?]\s*$/, 'a question']];
function storyErrors(D) {
  const e = [];
  if (!D.goal) e.push('no 本回總目標: give the chapter goal (and done) in series.json');
  if (!D.done) e.push('no 完成後的狀態: give the chapter done in series.json');
  if (!D.predict || !D.predict.q || !D.predict.a) e.push('no 先猜一題: give the chapter predict {q, a} in series.json');
  if (!D.verify) e.push('no verify(): end the chapter with a measured check (GDB, log or output) that the goal was reached');
  (D.sections || []).forEach((s, i) => {
    const w = `§${i + 1} "${plain(s.title)}"`;
    for (const [re, what] of CODE_TITLE) if (re.test(s.title)) e.push(`${w}: title looks like ${what}; name the goal instead (「讓 CPU 找到第一條指令」, not 「reset.S 的開頭」)`);
    if (!s.goal) e.push(`${w}: no goal — section(title, {goal, problem})`);
    if (!s.problem) e.push(`${w}: no problem — section(title, {goal, problem})`);
    const c = (s.blocks || []).find(b => b.type === 'conclude');
    if (!c) e.push(`${w}: no result — end with conclude(html, {proof})`);
    else if (!c.proof) e.push(`${w}: result has no proof — conclude(html, {proof: '實測值'}), or proof: '未確認：<how to check>'`);
  });
  return e;
}

const refsIn = html => [...String(html || '').matchAll(/data-ref="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/));
const statesIn = html => [...String(html || '').matchAll(/data-state="([^"]+)"/g)].map(m => m[1]);

function project(cfg) {
  const P = GEN.project({ encoding: 'utf8', ...cfg });
  if (!P.source) throw new Error('code-walkthrough gen-lib.js is too old: it has no `source` API (update the code-walkthrough skill)');
  const SRC = P.source;

  // code({file, fn, from?, to?, near?, skip?, focus, title?, note?})
  //   fn    substring of the function's signature line (start of the snippet's function; unique or with near)
  //   from/to  optional substrings that narrow the shown window inside the function (default: whole function); toNear picks among repeated "to" lines
  //   skip  [[fromText, toText, fromNear?, toNear?], …] ranges inside the window shown as "⋯ 略過 N 行"; toText = first line at or after fromText that contains it (or the one nearest toNear)
  //   focus { key: 'substring' | {has, refs:[figure ids], state:'figId:stateName', near} } — highlighted lines
  function codeBlock(o, at) {
    if (!o.file || !o.fn) throw new Error(`${at}: code needs {file, fn}`);
    const src = SRC.load(o.file);
    const start = SRC.find(o.file, o.fn, o.near, at + ' fn');
    const end = o.end ? SRC.find(o.file, o.end, start, at + ' end') : SRC.fnEnd(o.file, start);
    const inFn = (text, near, what) => {
      let best = -1;
      for (let n = start; n <= end; n++) if (src.lines[n - 1].includes(text) && (best < 0 || (near != null && Math.abs(n - near) < Math.abs(best - near)))) { if (near == null && best >= 0) throw new Error(`${at}: ${what} "${text}" occurs more than once in ${o.fn.trim()} (lines ${best}, ${n}); make it more specific`); best = n; }
      if (best < 0) throw new Error(`${at}: ${what} "${text}" not found in ${o.file}:${start}-${end}`);
      return best;
    };
    const a = o.from ? inFn(o.from, null, 'from') : start, b = o.to ? inFn(o.to, o.toNear, 'to') : end;
    if (b < a) throw new Error(`${at}: "to" comes before "from"`);
    const skip = (o.skip || []).map(([x, y, nx, ny]) => { const s = inFn(x, nx, 'skip'); let t = ny != null ? inFn(y, ny, 'skip end') : -1; for (let n = s; n <= b && t < 0; n++) if (src.lines[n - 1].includes(y)) t = n; if (t < 0) throw new Error(`${at}: skip end "${y}" not found between line ${s} and ${b}`); if (s < a || t > b || t < s) throw new Error(`${at}: skip [${x} … ${y}] is outside the window or reversed`); return [s, t]; });
    const lines = [];
    for (let n = a; n <= b; n++) {
      const sk = skip.find(([s, t]) => n >= s && n <= t);
      if (sk) { if (n === sk[0]) lines.push({ gap: sk[1] - sk[0] + 1 }); continue; }
      lines.push({ n, t: src.lines[n - 1].replace(/\t/g, '    '), off: !!src.off[n] });
    }
    const shown = lines.filter(l => l.n).length;
    if (shown > MAX_CODE_LINES) throw new Error(`${at}: ${shown} lines shown (max ${MAX_CODE_LINES}). A story shows the few lines that matter: narrow it with from/to or skip the boring parts`);
    const focus = {};
    for (const [k, v] of Object.entries(o.focus || {})) {
      const f = typeof v === 'string' ? { has: v } : v;
      const n = inFn(f.has, f.near, `focus ${k}`);
      const L = lines.find(l => l.n === n);
      if (!L) throw new Error(`${at}: focus ${k} (line ${n}) is not in the shown window (or is inside a skip)`);
      if (L.off) throw new Error(`${at}: focus ${k} at ${o.file}:${n} is in a #if block that is not compiled with the given flags/.config`);
      L.k = k; L.refs = f.refs || []; L.state = f.state || null;
      focus[k] = n;
    }
    return { type: 'code', file: o.file, abs: src.abs, title: o.title || o.fn.trim().replace(/\s*\{\s*$/, '').replace(/,\s*$/, ', …)'), start, end, lines, focus, note: o.note || null };
  }

  function chapter(opt) {
    if (!opt.series || opt.n == null) throw new Error('chapter({series, n}) is required');
    const seriesFile = path.resolve(opt.series), dir = path.dirname(seriesFile);
    const S = readSeries(seriesFile);
    const meta = S.chapters.find(c => c.n === opt.n);
    if (!meta) throw new Error(`chapter ${opt.n} is not in ${seriesFile}; add it to the outline first`);
    const idx = S.chapters.indexOf(meta);
    const sections = [];
    let recall = null, next = null, verify = null, verifyFig = null, cur = null;
    const files = new Set();
    const at = () => `回${opt.n} §${sections.length}${cur ? ` "${cur.title}"` : ''} block ${cur ? cur.blocks.length + 1 : 0}`;
    const add = b => { if (!cur) throw new Error(`${at()}: call section() before adding blocks`); cur.blocks.push(b); return C; };
    // the code lines inside an anim/tree/timeline figure are held to the source like every other code line
    const animCode = (f, where) => {
      if (!ANIM.TYPES.includes(f.type) || !f.code) return;
      const bad = ANIM.codeErrors(f, c => SRC.load(c).lines);
      if (bad.length) throw new Error(`${where}: figure "${f.id}": ${bad.join('; ')}`);
      f.code.abs = SRC.load(f.code.cite).abs; files.add(f.code.cite);
    };
    const cites = (c, where) => (c ? SRC.cite(c, where) : undefined);
    // an option the method does not read would vanish without a trace (e.g. cite on an aside): refuse it
    const only = (o, keys, where) => { for (const k of Object.keys(o)) if (!keys.includes(k)) throw new Error(`${where}: unknown option "${k}" (use ${keys.join(' ')})`); return o; };

    const C = {
      recall(html) { recall = html; return C; },
      // section(title, {lead}) — a 小節 answers one question; title is that question in plain words
      // section(title, {goal, problem}) — a 小節 is one step: title = its goal in plain words; goal = what the world
      // looks like after it; problem = what we have, what is missing, so the reader can guess the code before seeing it
      section(title, o = {}) { only(o, ['goal', 'problem', 'lead'], `回${opt.n} section "${title}"`); cur = { title, goal: o.goal || null, problem: o.problem || null, lead: o.lead || null, blocks: [] }; sections.push(cur); return C; },
      p(html, o = {}) { only(o, ['cite', 'walk'], at()); return add({ type: 'p', html, cite: cites(o.cite, at()), walk: o.walk }); },
      code(o) { const b = codeBlock(o, at()); files.add(o.file); if (o.walk) b.walk = o.walk; return add(b); },
      fig(f) {
        const { e } = figErrors(f); if (e.length) throw new Error(`${at()}: figure "${f.id}": ${e.join('; ')}`);
        const fig = JSON.parse(JSON.stringify(f)); animCode(fig, at());
        return add({ type: 'fig', fig, walk: f.walk });
      },
      aside(html, o = {}) {
        only(o, ['kind', 'title', 'limit'], at());
        const kind = o.kind || 'note';
        if (!ASIDE_KINDS.includes(kind)) throw new Error(`${at()}: aside kind "${kind}" (use ${ASIDE_KINDS.join(' ')})`);
        if (kind !== 'deep' && /進階/.test(o.title || '')) throw new Error(`${at()}: an 「進階」 aside uses kind 'deep' (collapsed, off the main line)`);
        if (kind === 'analogy' && !o.limit) throw new Error(`${at()}: an analogy needs {limit}: where the comparison stops being true`);
        return add({ type: 'aside', kind, html, limit: o.limit || null, title: o.title || null });
      },
      // conclude(html, {proof}) — the section's 結果: one sentence + the measured value that proves the goal is reached
      conclude(html, o = {}) { only(o, ['proof', 'cite'], at()); return add({ type: 'conclude', html, proof: o.proof || null, cite: cites(o.cite, at()) }); },
      // verify(html, {fig}) — the chapter's closing 驗收: a measurement (GDB, log, output) showing the chapter goal
      // reached; fig is an optional figure (e.g. a register table) that data-ref spans in html may point at
      verify(html, o = {}) {
        only(o, ['fig'], `回${opt.n} verify`);
        if (o.fig) { const { e } = figErrors(o.fig); if (e.length) throw new Error(`回${opt.n} verify: figure "${o.fig.id}": ${e.join('; ')}`); }
        verify = html; verifyFig = o.fig ? JSON.parse(JSON.stringify(o.fig)) : null; if (verifyFig) animCode(verifyFig, `回${opt.n} verify`); return C;
      },
      next(html) { next = html; return C; },
      emit() {
        if (!sections.length) throw new Error(`回${opt.n}: no sections`);
        if (idx > 0 && !recall) throw new Error(`回${opt.n}: recall('上回說到…') is required after chapter 1 — the reader needs the thread`);
        if (idx < S.chapters.length - 1 && !next) throw new Error(`回${opt.n}: next('下回…') is required unless this is the last chapter`);
        // every section ends on a conclusion; every ref/state points at something that exists in the same section
        sections.forEach((s, i) => {
          const where = `回${opt.n} §${i + 1} "${s.title}"`;
          if (!s.blocks.length || s.blocks[s.blocks.length - 1].type !== 'conclude') throw new Error(`${where}: a section ends with conclude() — the bold sentence the reader takes away`);
          if (s.blocks.filter(b => b.type === 'conclude').length > 1) throw new Error(`${where}: one conclude() per section (split the section if it has two takeaways)`);
          const figs = s.blocks.filter(b => b.type === 'fig').map(b => b.fig);
          const known = new Set(figs.flatMap(f => [f.id, ...figErrors(f).ids]));
          const states = new Set(figs.flatMap(f => (f.states || []).map(st => `${f.id}:${st.name}`)));
          const want = [], wantSt = [];
          for (const b of s.blocks) {
            if (b.type === 'code') for (const l of b.lines) { if (l.refs) want.push(...l.refs); if (l.state) wantSt.push(l.state); }
            for (const h of [b.html, b.limit]) { want.push(...refsIn(h)); wantSt.push(...statesIn(h)); }
          }
          for (const r of want) if (!known.has(r)) throw new Error(`${where}: data-ref / focus ref "${r}" matches no figure element in this section (known: ${[...known].join(', ') || 'none'})`);
          for (const r of wantSt) if (!states.has(r)) throw new Error(`${where}: state "${r}" is not a figId:stateName of a memory figure in this section`);
        });
        if (verify) {
          const known = new Set(verifyFig ? [verifyFig.id, ...figErrors(verifyFig).ids] : []);
          for (const r of refsIn(verify)) if (!known.has(r)) throw new Error(`回${opt.n} verify: data-ref "${r}" matches no element of the verify figure (known: ${[...known].join(', ') || 'none'})`);
          const states = new Set(((verifyFig && verifyFig.states) || []).map(st => `${verifyFig.id}:${st.name}`));
          for (const r of statesIn(verify)) if (!states.has(r)) throw new Error(`回${opt.n} verify: state "${r}" is not a figId:stateName of the verify figure`);
        }
        const anims = sections.flatMap(s => s.blocks).filter(b => b.fig && b.fig.type === 'anim');
        if (anims.length > 1) throw new Error(`回${opt.n}: ${anims.length} anim figures (${anims.map(b => b.fig.id).join(', ')}); at most one per chapter`);
        const words = sections.reduce((n, s) => n + textLen(s.title) + textLen(s.goal) + textLen(s.problem) + s.blocks.reduce((m, b) => m + textLen(b.html) + textLen(b.limit) + (b.type === 'code' ? b.lines.length * 4 : 0) + (b.type === 'fig' ? 120 : 0), 0), 0) + textLen(recall) + textLen(next) + textLen(verify) + (verifyFig ? 120 : 0);
        const minutes = Math.max(1, Math.round(words / 330));
        const prev = idx > 0 ? S.chapters[idx - 1] : null, nx = idx < S.chapters.length - 1 ? S.chapters[idx + 1] : null;
        const link = c => c && { n: c.n, title: c.title, href: pageName(c), ready: fs.existsSync(path.join(dir, pageName(c))) || c.n === opt.n };
        for (const s of sections) {
          s.goal = xref(s.goal, dir); s.problem = xref(s.problem, dir);
          // a conclusion is reused inside a link in the recap, so it stays plain
          for (const b of s.blocks) { if (b.type === 'p' || b.type === 'aside') b.html = xref(b.html, dir); if (b.proof) b.proof = xref(b.proof, dir); }
        }
        recall = xref(recall, dir); next = xref(next, dir); verify = xref(verify, dir);
        const D = {
          v: 1, kind: 'chapter', nav: seriesNav(dir), lab: nx ? null : S.lab || null, series: { title: S.title, subtitle: S.subtitle || null, count: S.chapters.length },
          n: meta.n, title: meta.title, predict: meta.predict || null, goal: meta.goal || null, done: meta.done || null, question: meta.question || null, recall, next, verify, verifyFig, sections, minutes,
          prev: link(prev), nextCh: link(nx), toc: S.chapters.map(c => ({ n: c.n, title: c.title, href: pageName(c) })),
          meta: { ...SRC.meta([...files]), variant: S.variant || null, root: P.ROOT.replace(/\\/g, '/') },
        };
        const bad = storyErrors(D);
        if (bad.length) throw new Error(`回${opt.n}: goal-first rules (references/style.md):\n  ` + bad.join('\n  '));
        const out = path.join(dir, pageName(meta));
        const size = writePage(out, D);
        meta.status = 'written';
        meta.minutes = minutes;
        meta.conclusions = sections.map(s => plain(s.blocks.find(b => b.type === 'conclude').html));
        // rename, so a neighbouring series building in parallel never reads a half-written file
        fs.writeFileSync(seriesFile + '.tmp', JSON.stringify(S, null, 2) + '\n');
        fs.renameSync(seriesFile + '.tmp', seriesFile);
        const codeN = sections.reduce((n, s) => n + s.blocks.filter(b => b.type === 'code').length, 0);
        const figN = sections.reduce((n, s) => n + s.blocks.filter(b => b.type === 'fig').length, 0);
        console.log(`${path.basename(out)}: sections=${sections.length} code=${codeN} figs=${figN} ~${minutes} min size=${(size / 1024).toFixed(0)}KB`);
        if (minutes < 8) console.log(`  note: ~${minutes} min is short for a chapter (target 15–20); is a section missing its picture or its line-by-line walk?`);
        if (minutes > 25) console.log(`  note: ~${minutes} min is long (target 15–20); consider splitting the chapter in the outline`);
        return C;
      },
    };
    return C;
  }

  return { chapter, source: SRC, ROOT: P.ROOT };
}

// index.html: title, gist, the map of the whole series, and every chapter (written or planned) from series.json
function emitIndex(seriesFile) {
  seriesFile = path.resolve(seriesFile);
  const S = readSeries(seriesFile), dir = path.dirname(seriesFile);
  if (S.map) { const { e } = figErrors(S.map); if (e.length) throw new Error(`series.json map: ${e.join('; ')}`); }
  const chapters = S.chapters.map(c => ({ ...c, href: pageName(c), ready: fs.existsSync(path.join(dir, pageName(c))) }));
  for (const c of chapters) if (c.status === 'written' && !c.ready) throw new Error(`series.json: chapter ${c.n} is marked written but ${c.href} does not exist`);
  const D = { v: 1, kind: 'index', nav: seriesNav(dir), lab: S.lab || null, series: { title: S.title, subtitle: S.subtitle || null, count: chapters.length }, gist: S.gist || null, intro: xref(S.intro, dir) || null, map: S.map || null, chapters, variant: S.variant || null, generated: new Date().toISOString().slice(0, 16).replace('T', ' ') };
  const out = path.join(dir, 'index.html');
  writePage(out, D);
  console.log(`index.html: ${chapters.filter(c => c.ready).length}/${chapters.length} chapters written`);
}

module.exports = { project, emitIndex, readSeries, readPage, pageName, figErrors, storyErrors, FIG_TYPES, NODE_KINDS, EDGE_KINDS, CLS };
