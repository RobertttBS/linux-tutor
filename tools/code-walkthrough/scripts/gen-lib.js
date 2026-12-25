// code-walkthrough generator library (trace format v3).
//
//   const { trace, stepOf } = require('<skill>/scripts/gen-lib.js').project({ root, config, flags });
//
// - loads real source, resolves and verifies anchors (a substring near an approximate line)
// - evaluates #if/#elif/#else/#endif against VERIFIED values (a Linux .config and/or a flag table) to grey out
//   uncompiled lines; a name that is in neither is unknown, and unknown blocks are never greyed
// - records steps with full panel snapshots (diagram / ds / grid / kv) and emits one self-contained HTML per scenario
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const TEMPLATE = path.resolve(__dirname, '..', 'assets', 'viewer.template.html');
const TRACE_RE = /const D = (\{.*\});\r?\nconst S/s;
const EXEC = ['run', 'model', 'narr', 'concept'];
const KINDS = ['intro', 'overview', 'detail'];
const LINK_KINDS = ['call', 'mem-r', 'mem-w', 'mmio-r', 'mmio-w', 'cfg-r', 'cfg-w', 'dma-r', 'dma-w', 'irq', 'signal'];
// what a box IS — drawn with its own shape so the reader can tell it at a glance (references/api.md, "element kinds")
const BOX_KINDS = ['group', 'code', 'hw', 'mem', 'regs', 'struct', 'bus'];
const FIELD_KINDS = ['mem', 'regs', 'struct'];
const DS_SHAPES = ['array', 'memory', 'nodes'];
const DS_LAYOUTS = ['list', 'tree', 'graph'];
const CELL_CLS = ['home', 'good', 'moved', 'need', 'bad', 'ff', 'pool', 'hw', 'hr'];
const clsErrors = (c, where) => (c == null ? [] : typeof c !== 'string' ? [`${where}: classes must be a string`]
  : c.split(/\s+/).filter(x => x && !CELL_CLS.includes(x)).map(x => `${where}: unknown class "${x}" (use ${CELL_CLS.join(' ')})`));

// box.fields accepts ['0x14', 'CC'] / ['0x14', 'CC', 'cc'] / 'name' / '…' (gap) / '… text' / {id, name, off} / {gap}
// and is normalised to [{id, name, off}|{gap}] so the viewer and check.js see one form.
function normFields(box, where) {
  if (box.fields == null) return;
  if (!Array.isArray(box.fields) || !box.fields.length) throw new Error(`${where}: box "${box.id}".fields must be a non-empty array`);
  const seen = new Set();
  box.fields = box.fields.map(f => {
    if (typeof f === 'string' && /^(…|\.\.\.)/.test(f)) return { gap: f.replace(/^(…|\.\.\.)\s*/, '') };
    if (f && typeof f === 'object' && !Array.isArray(f) && 'gap' in f) return { gap: String(f.gap || '') };
    let off = null, name, id;
    if (typeof f === 'string') name = f;
    else if (Array.isArray(f)) [off, name, id] = f;
    else if (f && typeof f === 'object') ({ off = null, name, id } = f);
    if (!name) throw new Error(`${where}: box "${box.id}" has a field without a name`);
    id = String(id || name).replace(/[^\w]/g, '_');
    if (seen.has(id)) throw new Error(`${where}: box "${box.id}" has two fields with id "${id}" (give one an explicit id)`);
    seen.add(id);
    return { id, name: String(name), off: off == null ? null : String(off) };
  });
}

// Read the trace object back out of an emitted page.
function readTrace(htmlFile) {
  const m = fs.readFileSync(htmlFile, 'utf8').match(TRACE_RE);
  if (!m) throw new Error(htmlFile + ': no trace found (not a code-walkthrough page?)');
  return JSON.parse(m[1]);
}

// "file.html#N" for the step whose `short` label matches, so links between pages survive regeneration.
// The target page must already be emitted, so generate drill-down pages before the page that links to them.
function stepOf(htmlFile, short) {
  const i = readTrace(htmlFile).steps.findIndex(s => s.short === short);
  if (i < 0) throw new Error(`${htmlFile}: no step with short label "${short}"`);
  return `${path.basename(htmlFile)}#${i + 1}`;
}

const sha1 = file => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 16);

// Linux .config -> { known: {NAME: value}, undef: Set(NAME) }  (see references/api.md, "Kconfig")
function parseConfig(file) {
  const known = {}, undef = new Set();
  for (const ln of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    let m;
    if ((m = ln.match(/^(CONFIG_\w+)=(.*)$/))) {
      const [, n, v] = m;
      if (v === 'y') { known[n] = 1; undef.add(n + '_MODULE'); }
      else if (v === 'm') { known[n + '_MODULE'] = 1; undef.add(n); }
      else if (/^-?(0x[0-9a-fA-F]+|\d+)$/.test(v)) known[n] = Number(v);
      else known[n] = v.replace(/^"|"$/g, '');           // string: usable by #ifdef, not by arithmetic
    } else if ((m = ln.match(/^# (CONFIG_\w+) is not set$/))) { undef.add(m[1]); undef.add(m[1] + '_MODULE'); }
  }
  for (const n of Object.keys(known)) undef.delete(n);
  // Zephyr omits a symbol from .config when its dependencies are not met (CONFIG_SMP on a single-core SoC),
  // and autoconf.h is generated from .config: a CONFIG_ name that is not listed is not defined.
  const has = undef.has.bind(undef);
  undef.has = n => has(n) || (/^CONFIG_/.test(n) && !(n in known));
  return { known, undef };
}

// ---------- diagram layout (shared by gen-lib and check.js) ----------
// Returns { all: Map(id -> {t:'box'|'ring'|'link', e}), visible: Set(id) } or throws with a precise message.
function layoutIndex(layout, show, where = 'diagram') {
  if (!layout || typeof layout !== 'object') throw new Error(`${where}: layout is required`);
  const all = new Map();
  const add = (t, e) => {
    if (!e || !e.id) throw new Error(`${where}: a ${t} without id`);
    if (all.has(e.id)) throw new Error(`${where}: duplicate id "${e.id}"`);
    all.set(e.id, { t, e });
  };
  (layout.boxes || []).forEach(e => add('box', e));
  (layout.rings || []).forEach(e => add('ring', e));
  (layout.links || []).forEach(e => add('link', e));
  // fields of mem/regs/struct boxes are addressable as "box.field" (values, focus, link ends)
  for (const b of layout.boxes || []) {
    if (b.kind != null && !BOX_KINDS.includes(b.kind)) throw new Error(`${where}: box "${b.id}" kind "${b.kind}" is not one of ${BOX_KINDS.join(', ')}`);
    if (b.fields == null) continue;
    if (!FIELD_KINDS.includes(b.kind)) throw new Error(`${where}: box "${b.id}" has fields, so its kind must be one of ${FIELD_KINDS.join(', ')}`);
    normFields(b, where);
    for (const f of b.fields) if (f.id) all.set(b.id + '.' + f.id, { t: 'field', e: { id: b.id + '.' + f.id, parent: b.id } });
  }
  for (const b of layout.boxes || []) if (b.fields && (layout.boxes || []).concat(layout.rings || []).some(x => x.parent === b.id))
    throw new Error(`${where}: box "${b.id}" has fields and children; put the fields in a child box of kind regs/struct`);
  for (const [id, { t, e }] of all) {
    if (t === 'field') continue;
    if (t === 'link') {
      for (const k of ['from', 'to']) { const x = all.get(e[k]); if (!x || x.t === 'link') throw new Error(`${where}: link "${id}".${k} "${e[k]}" is not a box, ring or field`); }
      if (!LINK_KINDS.includes(e.kind)) throw new Error(`${where}: link "${id}" kind "${e.kind}" is not one of ${LINK_KINDS.join(', ')}`);
      continue;
    }
    if (!Array.isArray(e.at) || e.at.length !== 2) throw new Error(`${where}: ${t} "${id}" needs at: [col, row]`);
    if (t === 'box' && (!Array.isArray(e.span) || e.span.length !== 2)) throw new Error(`${where}: box "${id}" needs span: [w, h]`);
    if (t === 'ring' && !(e.size >= 2 && e.size <= 32)) throw new Error(`${where}: ring "${id}" needs size 2..32`);
    if (e.parent) { const p = all.get(e.parent); if (!p || p.t !== 'box') throw new Error(`${where}: ${t} "${id}" parent "${e.parent}" is not a box`); }
  }
  const visible = new Set();
  const addUp = id => { for (let x = all.get(id); x; x = x.e.parent ? all.get(x.e.parent) : null) visible.add(x.e.id); };
  if (show) {
    for (const id of show) { const x = all.get(id); if (!x) throw new Error(`${where}: show lists unknown id "${id}"`); if (x.t === 'link') visible.add(id); else addUp(id); }
    for (const [id, { t, e }] of all) if (t === 'link' && !show.includes(id) && visible.has(e.from) && visible.has(e.to)) visible.add(id);
    for (const id of show) { const x = all.get(id); if (x.t === 'link' && !(visible.has(x.e.from) && visible.has(x.e.to))) throw new Error(`${where}: shown link "${id}" connects a hidden element`); }
  } else for (const id of all.keys()) visible.add(id);
  for (const [id, { t, e }] of all) if (t === 'field' && visible.has(e.parent)) visible.add(id);   // a row is live when its box is
  return { all, visible };
}

// Errors (strings) for one diagram snapshot against its panel.
function diagramErrors(panel, d, idx) {
  const errs = [], { all, visible } = idx;
  const want = (id, types, field) => {
    const x = all.get(id);
    if (!x) errs.push(`${field}: unknown id "${id}"`);
    else if (!types.includes(x.t)) errs.push(`${field}: "${id}" is a ${x.t}, expected ${types.join('/')}`);
    else if (!visible.has(id)) errs.push(`${field}: "${id}" is not in this panel's show list`);
  };
  if (!d || typeof d !== 'object' || Array.isArray(d)) return ['snapshot must be an object'];
  for (const k of Object.keys(d)) if (!['active', 'focus', 'values', 'label', 'rings'].includes(k)) errs.push(`unknown field "${k}"`);
  (d.active || []).forEach(id => want(id, ['link'], 'active'));
  (d.focus || []).forEach(id => want(id, ['box', 'ring', 'field'], 'focus'));
  for (const [id, v] of Object.entries(d.values || {})) {
    want(id, ['box', 'field'], 'values');
    if (Array.isArray(v) ? !(v.length >= 1 && v.length <= 2) : !['string', 'number'].includes(typeof v)) errs.push(`values.${id} must be text or [text, classes]`);
    else if (Array.isArray(v)) errs.push(...clsErrors(v[1], `values.${id}`));
  }
  Object.keys(d.label || {}).forEach(id => want(id, ['link'], 'label'));
  for (const [id, r] of Object.entries(d.rings || {})) {
    want(id, ['ring'], 'rings');
    const x = all.get(id); if (!x || x.t !== 'ring') continue;
    const n = x.e.size;
    if (!Array.isArray(r.cells) || r.cells.length !== n) errs.push(`rings.${id}.cells must have ${n} entries`);
    for (const [p, v] of Object.entries(r.ptrs || {})) if (!(Number.isInteger(v) && v >= 0 && v < n)) errs.push(`rings.${id}.ptrs.${p} = ${v} is outside 0..${n - 1}`);
  }
  return errs;
}

// ---------- ds panel (data-structure shapes) ----------
// Errors (strings) for one ds snapshot: { items: [array|memory|nodes], focus: ['item' | 'item/node'] }.
function dsErrors(d) {
  const errs = [];
  if (!d || typeof d !== 'object' || !Array.isArray(d.items)) return ['ds snapshot must be { items: [...] }'];
  for (const k of Object.keys(d)) if (!['items', 'focus'].includes(k)) errs.push(`unknown field "${k}"`);
  const ids = new Map();
  const cell = (c, w) => (c == null ? [] : !Array.isArray(c) || c.length < 1 ? [`${w} must be [text, classes, tag] or null`] : clsErrors(c[1], w));
  for (const [n, it] of d.items.entries()) {
    const w = `items[${n}]${it && it.id ? ` "${it.id}"` : ''}`;
    if (!it || !it.id || /[./]/.test(it.id)) { errs.push(`${w}: needs an id without "." or "/"`); continue; }
    if (ids.has(it.id)) errs.push(`${w}: duplicate item id`);
    if (!DS_SHAPES.includes(it.shape)) { errs.push(`${w}: shape "${it.shape}" is not one of ${DS_SHAPES.join(', ')}`); continue; }
    const nodes = new Map();
    ids.set(it.id, nodes);
    if (it.shape === 'array') {
      if (!Array.isArray(it.cells) || !it.cells.length) errs.push(`${w}: cells must be a non-empty array`);
      else it.cells.forEach((c, i) => errs.push(...cell(c, `${w}.cells[${i}]`)));
      for (const [p, v] of Object.entries(it.ptrs || {})) if (!(Number.isInteger(v) && v >= -1 && v <= (it.cells || []).length))
        errs.push(`${w}.ptrs.${p} = ${v} is outside -1..${(it.cells || []).length} (one past either end is allowed)`);
    } else if (it.shape === 'memory') {
      if (!Array.isArray(it.rows) || !it.rows.length) { errs.push(`${w}: rows must be a non-empty array`); continue; }
      let last = -Infinity;
      it.rows.forEach((r, i) => {
        if (r && 'gap' in r) return;
        if (!r || typeof r.at !== 'number') { errs.push(`${w}.rows[${i}]: needs a numeric at (offset from base)`); return; }
        if (r.at < last) errs.push(`${w}.rows[${i}]: rows must be in address order`);
        last = r.at;
        if (r.id) nodes.set(r.id, true);
        errs.push(...clsErrors(r.cls, `${w}.rows[${i}]`));
      });
      for (const [p, v] of Object.entries(it.ptrs || {})) if (v !== null && typeof v !== 'number') errs.push(`${w}.ptrs.${p} must be an address (number) or null`);
    } else {
      if (!DS_LAYOUTS.includes(it.layout)) errs.push(`${w}: layout "${it.layout}" is not one of ${DS_LAYOUTS.join(', ')}`);
      if (!Array.isArray(it.nodes)) { errs.push(`${w}: nodes must be an array`); continue; }
      const groups = new Map();
      for (const nd of it.nodes) {
        if (!nd || !nd.id || /[./]/.test(nd.id)) { errs.push(`${w}: a node needs an id without "." or "/"`); continue; }
        if (nodes.has(nd.id)) errs.push(`${w}: duplicate node "${nd.id}"`);
        nodes.set(nd.id, true);
        errs.push(...clsErrors(nd.cls, `${w}/${nd.id}`));
        const g = new Set();
        for (const f of nd.fields || []) {
          if (!Array.isArray(f) || !f[0]) { errs.push(`${w}/${nd.id}: a field must be [name, value, classes]`); continue; }
          const dot = String(f[0]).indexOf('.');
          if (dot > 0) g.add(f[0].slice(0, dot));
          errs.push(...clsErrors(f[2], `${w}/${nd.id}.${f[0]}`));
        }
        groups.set(nd.id, g);
      }
      const target = (t, wh) => {
        if (t === null) return;
        if (typeof t !== 'string') { errs.push(`${wh}: a ref is "node", "node.group" or null`); return; }
        const [nid, grp] = t.split('.');
        if (!nodes.has(nid)) errs.push(`${wh}: ref to unknown node "${nid}"`);
        else if (grp && !groups.get(nid).has(grp)) errs.push(`${wh}: node "${nid}" has no embedded group "${grp}" (fields named "${grp}.xxx")`);
      };
      for (const nd of it.nodes) for (const f of (nd && nd.fields) || [])
        if (Array.isArray(f) && f[1] && typeof f[1] === 'object') target(f[1].ref, `${w}/${nd.id}.${f[0]}`);
      for (const [v, t] of Object.entries(it.vars || {})) target(t, `${w}.vars.${v}`);
      if (it.start != null && !nodes.has(it.start)) errs.push(`${w}: start "${it.start}" is not a node`);
    }
  }
  for (const f of d.focus || []) {
    const [i, n] = String(f).split('/');
    if (!ids.has(i)) errs.push(`focus: unknown item "${i}"`);
    else if (n && !ids.get(i).has(n)) errs.push(`focus: item "${i}" has no node/row "${n}"`);
  }
  return errs;
}

// dsWalk(): builds `nodes` items from the port's own JS objects, so the picture is the executed state.
//   const W = dsWalk();      // one per generator: an object keeps the same node id on every step
//   W.nodes({ id: 'lst', layout: 'list', start: 'H', label, vars: { head: H, pos: null }, objects: [H, a, b], embed: ['node'],
//             fmt: (key, v, obj) => string, mark: { 'A': 'need', 'A.node.next': 'hw' } })
// Each plain object becomes a node. Keys starting with "_" are hidden; _id names the node, _t is its title,
// _cls its classes. A key listed in `embed` is a struct embedded in its owner (e.g. struct list_head): its fields are
// shown inside the owner as "key.field", and pointers to it land on that part of the owner (container_of).
// List every owner in `objects` so pointers to its embedded parts are recognised. null = NULL pointer;
// undefined keys are skipped; arrays of objects become ref fields key[i]; other arrays are shown as text.
function dsWalk() {
  const ids = new WeakMap(); let auto = 0;
  const idOf = o => {
    if (!ids.has(o)) ids.set(o, o._id != null ? String(o._id) : 'n' + (++auto));
    return ids.get(o);
  };
  return {
    id: idOf,
    nodes(opt) {
      const embed = new Set(opt.embed || []), owner = new Map(), done = new Set();
      const fmt = opt.fmt || ((k, v) => String(v));
      const isNode = o => o && typeof o === 'object' && !Array.isArray(o);
      const reg = o => { for (const k of embed) if (isNode(o[k])) owner.set(o[k], o); };
      (opt.objects || []).forEach(o => isNode(o) && reg(o));
      const queue = [...(opt.objects || []), ...Object.values(opt.vars || {})];
      const fieldsOf = (o, prefix, out) => {
        for (const [k, v] of Object.entries(o)) {
          if (k[0] === '_' || v === undefined) continue;
          const name = prefix + k;
          if (prefix === '' && embed.has(k) && isNode(v)) { fieldsOf(v, k + '.', out); continue; }
          if (v === null) out.push([name, { ref: null }]);
          else if (isNode(v)) { out.push([name, { ref: v }]); queue.push(v); }
          else if (Array.isArray(v) && v.some(isNode)) v.forEach((x, i) => { out.push([`${name}[${i}]`, isNode(x) ? { ref: x } : x == null ? { ref: null } : fmt(k, x, o)]); if (isNode(x)) queue.push(x); });
          else out.push([name, Array.isArray(v) ? '[' + v.map(x => fmt(k, x, o)).join(', ') + ']' : fmt(k, v, o)]);
        }
      };
      const raw = [];   // objects in the given order, then in the order they are reached
      while (queue.length) {
        const o = queue.shift();
        if (!isNode(o)) continue;
        const top = owner.get(o) || o;
        if (done.has(top)) continue;
        done.add(top); reg(top);
        const fields = []; fieldsOf(top, '', fields);
        raw.push({ o: top, fields });
      }
      const refId = t => {
        if (t === null) return null;
        const own = owner.get(t);
        if (own) { const key = [...embed].find(k => own[k] === t); return idOf(own) + '.' + key; }
        return idOf(t);
      };
      const mark = opt.mark || {};
      const nodes = raw.map(({ o, fields }) => {
        const id = idOf(o);
        return { id, title: o._t != null ? String(o._t) : '', cls: [o._cls, mark[id]].filter(Boolean).join(' ') || undefined,
          fields: fields.map(([n, v]) => {
            const c = mark[id + '.' + n];
            const val = v && typeof v === 'object' ? { ref: refId(v.ref) } : v;
            return c ? [n, val, c] : [n, val];
          }) };
      });
      const vars = {};
      for (const [k, v] of Object.entries(opt.vars || {})) vars[k] = v == null ? null : refId(v);
      const it = { id: opt.id, shape: 'nodes', layout: opt.layout || 'list', nodes, vars };
      for (const k of ['label', 'start', 'next', 'children']) if (opt[k] != null) it[k] = opt[k];
      return it;
    },
  };
}

// cfg: { root, config, flags = {}, encoding = 'utf8', template }
//   root     absolute path of the source tree (anchors' file paths are relative to it; git stamp is taken here)
//   config   optional Linux .config; its symbols become known values (flags override them)
//   flags    { NAME: value } for preprocessor names whose value was CHECKED for the build being explained
//   encoding how to read source files; recorded in the page so check.js reads them the same way
function project(cfg) {
  if (!cfg || !cfg.root) throw new Error('project({root}) is required');
  const ROOT = path.resolve(cfg.root), ENC = cfg.encoding || 'utf8';
  const template = cfg.template || TEMPLATE;
  let FLAGS = {}, UNDEF = new Set(), CONFIG = null;
  if (cfg.config) {
    const abs = path.resolve(cfg.config);
    if (!fs.existsSync(abs)) throw new Error(`project({config}): ${abs} does not exist`);
    const c = parseConfig(abs);
    FLAGS = c.known; UNDEF = c.undef;
    const repo = path.resolve(__dirname, '..', '..', '..') + path.sep; // 頁面會公開，不寫出這台電腦的路徑
    CONFIG = { path: (abs.startsWith(repo) ? abs.slice(repo.length) : abs).replace(/\\/g, '/'), hash: sha1(abs) };
  }
  for (const [n, v] of Object.entries(cfg.flags || {})) { FLAGS[n] = v; UNDEF.delete(n); }

  // The west workspace itself is not a git repo; the stamp comes from <root>/zephyr.
  const GITROOT = fs.existsSync(path.join(ROOT, '.git')) ? ROOT : path.join(ROOT, 'zephyr');
  function git(cmd) { try { return execSync('git ' + cmd, { cwd: GITROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) { return '?'; } }
  function gitStamp(files) {
    const inRepo = files.map(f => path.relative(GITROOT, absOf(f))).filter(f => !f.startsWith('..'));
    const dirty = inRepo.length ? git('status --porcelain -- ' + inRepo.map(f => `"${f}"`).join(' ')) : '';
    return { branch: git('rev-parse --abbrev-ref HEAD'), commit: git('rev-parse --short=12 HEAD'), sha: git('rev-parse HEAD'),
      dirty: dirty && dirty !== '?' ? dirty.split('\n').map(s => s.trim()) : [] };
  }
  // "apps/…" is the tutorial's own example code in this repo; every other path is relative to root
  const REPO = path.resolve(__dirname, '..', '..', '..');
  const absOf = rel => path.join(rel.startsWith('apps/') ? REPO : ROOT, rel);

  const fileCache = {};
  function loadFile(rel) {
    if (!fileCache[rel]) {
      const abs = absOf(rel);
      const lines = fs.readFileSync(abs, ENC).split(/\r?\n/);
      fileCache[rel] = { rel, abs: rel.startsWith('apps/') ? rel : abs.replace(/\\/g, '/'), lines, off: ppInactive(lines) };
    }
    return fileCache[rel];
  }

  // three-valued evaluation of a preprocessor expression: 1, 0 or null (unknown)
  function ppEval(expr) {
    const unk = [];
    const u = n => { let i = unk.indexOf(n); if (i < 0) i = unk.push(n) - 1; return ' @' + i + ' '; };
    let e = expr.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
    if (/\bIS_REACHABLE\s*\(/.test(e)) return null;
    // <linux/kconfig.h>: IS_BUILTIN(X) = X defined to 1; IS_MODULE(X) = X_MODULE defined to 1; IS_ENABLED = either
    e = e.replace(/\bIS_ENABLED\s*\(\s*(\w+)\s*\)/g, '(__isone($1) || __isone($1_MODULE))')
      .replace(/\bIS_BUILTIN\s*\(\s*(\w+)\s*\)/g, '__isone($1)')
      .replace(/\bIS_MODULE\s*\(\s*(\w+)\s*\)/g, '__isone($1_MODULE)');
    e = e.replace(/__isone\((\w+)\)/g, (m, n) => (n in FLAGS ? (Number(FLAGS[n]) === 1 ? ' 1 ' : ' 0 ') : UNDEF.has(n) ? ' 0 ' : u('isone ' + n)));
    e = e.replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (m, n) => (n in FLAGS ? ' 1 ' : UNDEF.has(n) ? ' 0 ' : u('defined ' + n)));
    e = e.replace(/\b(0[xX][0-9a-fA-F]+|\d+)[uUlL]*\b/g, (m, n) => String(Number(n)));
    e = e.replace(/[A-Za-z_]\w*/g, n => {
      if (n in FLAGS) { const v = Number(FLAGS[n]); return Number.isFinite(v) ? String(v) : u(n); }
      return UNDEF.has(n) ? '0' : u(n);   // an undefined identifier is 0 in #if
    });
    if (/[^0-9@\s()&|!=<>+\-*]/.test(e) || unk.length > 6) return null;
    if (unk.length && /[=<>+\-*]/.test(e)) return null; // unknown names in arithmetic or comparison: do not guess
    // known only if every assignment of the unknown names gives the same answer
    let res = null;
    for (let m = 0; m < (1 << unk.length); m++) {
      let v;
      try { v = Function('return (' + e.replace(/@(\d+)/g, (x, i) => ((m >> +i) & 1)) + ') ? 1 : 0')(); } catch (x) { return null; }
      if (res === null) res = v; else if (res !== v) return null;
    }
    return res;
  }
  const isDefined = n => (n in FLAGS ? 1 : UNDEF.has(n) ? 0 : null);

  // boolean array indexed by 1-based line number: true = the line is in a block known not to be compiled
  function ppInactive(lines) {
    const off = new Array(lines.length + 2).fill(false);
    const st = []; // {parentDead, state:'on'|'off'|'unk', taken:bool|null}
    const dead = () => st.some(s => s.parentDead || s.state === 'off');
    lines.forEach((ln, i) => {
      const m = ln.match(/^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)$/);
      if (!m) { off[i + 1] = dead(); return; }
      const [, d, rest] = m;
      if (d === 'if' || d === 'ifdef' || d === 'ifndef') {
        // #ifdef/#ifndef: a name is known defined (flags/.config) or known undefined (.config "not set"); else unknown
        let v = d === 'if' ? ppEval(rest) : isDefined(rest.trim().split(/\s/)[0]);
        if (d === 'ifndef' && v !== null) v = 1 - v;
        st.push({ parentDead: dead(), state: v === null ? 'unk' : v ? 'on' : 'off', taken: v === null ? null : !!v });
      } else if (d === 'elif' || d === 'else') {
        const s = st[st.length - 1]; if (!s) return;
        if (s.taken === true) s.state = 'off';
        else if (s.taken === null) s.state = 'unk';
        else { const v = d === 'else' ? 1 : ppEval(rest); s.state = v === null ? 'unk' : v ? 'on' : 'off'; s.taken = v === null ? null : !!v; }
      } else st.pop();
      off[i + 1] = false; // directive lines themselves stay visible
      if (st.length && st[st.length - 1].parentDead) off[i + 1] = true;
    });
    return off;
  }

  // end line of the function whose signature is at or just before `start`, by brace matching
  function findEnd(src, start, key) {
    let depth = 0, seen = false;
    for (let n = start; n <= src.lines.length; n++) {
      if (src.off[n]) continue;
      const t = src.lines[n - 1].replace(/\/\/.*$/, '').replace(/"(\\.|[^"\\])*"/g, '""').replace(/'(\\.|[^'\\])*'/g, "''");
      for (const ch of t) {
        if (ch === '{') { depth++; seen = true; } else if (ch === '}') depth--;
        if (seen && depth === 0) return n;
      }
      if (n - start > 5000) break;
    }
    throw new Error(`fn ${key}: could not find the closing brace from ${src.rel}:${start}; pass {end} explicitly`);
  }

  // cite: [file, substring, approxLine?] or a list of them — where a claim in the step (usually in deep) comes from.
  // Resolved to the line that contains the substring, so the page never hard-codes a line number; check.js re-finds
  // the substring later and fails when it is gone. Without approxLine the substring must occur exactly once.
  function resolveCites(c, at) {
    if (c == null) return undefined;
    const list = Array.isArray(c) && typeof c[0] === 'string' ? [c] : c;
    if (!Array.isArray(list) || !list.length) throw new Error(`${at}: cite must be [file, substring, approxLine?] or a list of them`);
    return list.map(x => {
      const [file, has, approx] = Array.isArray(x) ? x : [];
      if (!file || !has) throw new Error(`${at}: cite needs [file, substring, approxLine?]`);
      const src = loadFile(file);
      const hits = [];
      src.lines.forEach((l, i) => { if (l.includes(has)) hits.push(i + 1); });
      if (!hits.length) throw new Error(`${at}: cite "${has}" not found in ${file}`);
      let line = hits[0];
      if (approx != null) line = hits.reduce((b, n) => (Math.abs(n - approx) < Math.abs(b - approx) ? n : b));
      else if (hits.length > 1) throw new Error(`${at}: cite "${has}" occurs ${hits.length} times in ${file} (lines ${hits.slice(0, 5).join(', ')}…); pass an approximate line as the third element`);
      return { file, abs: src.abs, has, line, approx: approx ?? null };
    });
  }

  function trace(opt) {
    const kind = opt.kind || 'detail';
    if (!KINDS.includes(kind)) throw new Error(`trace({kind}): "${kind}" is not one of ${KINDS.join(', ')}`);
    const fns = {}, anchors = {}, steps = [], panels = [], diagIdx = {};
    let phase = '';
    const T = {
      // fn(key, {file, name, start, end?}) — the line range anchors may fall in; end is brace-matched when omitted
      fn(key, o) {
        const src = loadFile(o.file);
        if (o.start < 1 || o.start > src.lines.length) throw new Error(`fn ${key}: ${o.file}:${o.start} is outside the file`);
        fns[key] = { ...o, end: o.end || findEnd(src, o.start, key), name: o.name || key, src, used: [] };
        return T;
      },
      // anchors({ key: [fnKey, approxLine, substring] }) — nearest line within the function that contains the substring
      anchors(tbl) {
        for (const [k, [fnKey, approx, text]] of Object.entries(tbl)) {
          const F = fns[fnKey]; if (!F) throw new Error('anchor ' + k + ': unknown fn ' + fnKey);
          const L = F.src.lines; let best = -1;
          for (let d = 0; d <= 60 && best < 0; d++) for (const n of [approx - d, approx + d]) {
            if (n >= F.start && n <= F.end && L[n - 1] !== undefined && L[n - 1].includes(text)) { best = n; break; }
          }
          if (best < 0) throw new Error(`anchor ${k}: "${text}" not found near ${F.file}:${approx} (within ${F.start}-${F.end})`);
          if (F.src.off[best]) throw new Error(`anchor ${k}: ${F.file}:${best} is in a #if block that is not compiled with the given flags/.config`);
          anchors[k] = { fn: fnKey, line: best }; F.used.push(best);
        }
        return T;
      },
      // panel({id, type:'diagram'|'ds'|'grid'|'kv', title, wide, legend, layout, show})
      panel(p) {
        if (!['grid', 'kv', 'diagram', 'ds'].includes(p.type)) throw new Error(`panel "${p.id}": type must be diagram, ds, grid or kv`);
        if (panels.some(q => q.id === p.id)) throw new Error(`panel "${p.id}" declared twice`);
        if (p.type === 'grid' && kind !== 'detail') throw new Error(`panel "${p.id}": a ${kind} page shows diagrams, not grid tables (put tables on a detail page)`);
        if (p.type === 'kv' && kind === 'overview') throw new Error(`panel "${p.id}": an overview page shows diagrams only; kv tables belong on detail pages`);
        if (p.type === 'kv' && kind === 'intro' && panels.some(q => q.type === 'kv')) throw new Error(`panel "${p.id}": an intro page may have one kv panel (the glossary)`);
        if (p.type === 'diagram') {
          const idx = layoutIndex(p.layout, p.show, `panel "${p.id}"`);
          diagIdx[p.id] = idx;
          panels.push({ id: p.id, type: 'diagram', title: p.title, legend: p.legend, layout: JSON.parse(JSON.stringify(p.layout)), show: [...idx.visible] });
        } else if (p.type === 'ds') panels.push({ id: p.id, type: 'ds', title: p.title, legend: p.legend });
        else panels.push(p);
        return T;
      },
      phase(p) { phase = p; return T; },
      // step(anchorKey|null, html, {lane, exec, short, simple, deep, analogy:{text,limit}, ask, answer, link:{href,label}, drill:{page,short,label}, P})
      //   simple = layer 1 (one plain sentence), html = layer 2 (real names + mechanism), deep = layer 3 (fields, edge cases, arithmetic)
      step(a, text, o = {}) {
        const at = `step "${o.short || a}"`;
        const exec = o.exec || 'run';
        if (!EXEC.includes(exec)) throw new Error(`${at}: exec "${exec}" is not one of ${EXEC.join(', ')}`);
        if (exec === 'concept' && kind !== 'intro') throw new Error(`${at}: exec 'concept' is only allowed on kind:'intro' pages`);
        let A = null;
        if (a == null) { if (exec !== 'concept') throw new Error(`${at}: only a concept step may have no anchor`); }
        else { A = anchors[a]; if (!A) throw new Error('unknown anchor ' + a); }
        if (!!o.ask !== !!o.answer) throw new Error(`${at}: ask and answer go together (the answer is shown on this step when the reader continues)`);
        if (o.drill && !(o.drill.page && o.drill.short && o.drill.label)) throw new Error(`${at}: drill needs {page, short, label}`);
        for (const e of layerErrors(o)) throw new Error(`${at}: ${e}`);
        const cite = resolveCites(o.cite, at);
        if (opt.lanes && o.lane != null && !(o.lane >= 0 && o.lane < opt.lanes.length)) throw new Error(`${at}: lane ${o.lane} out of range`);
        const P = JSON.parse(JSON.stringify(o.P || {}));
        for (const [id, d] of Object.entries(P)) {
          const p = panels.find(q => q.id === id);
          if (!p) throw new Error(`${at}: unknown panel "${id}"`);
          if (p.type === 'diagram') { const e = diagramErrors(p, d, diagIdx[id]); if (e.length) throw new Error(`${at}: diagram "${id}": ${e.join('; ')}`); }
          if (p.type === 'ds') { const e = dsErrors(d); if (e.length) throw new Error(`${at}: ds "${id}": ${e.join('; ')}`); }
          if (p.type === 'grid' && !Array.isArray(d.rows)) throw new Error(`${at}: grid panel "${id}" snapshot has no rows`);
        }
        steps.push({ ph: phase, fn: A ? A.fn : null, line: A ? A.line : null, text, lane: opt.lanes ? (o.lane ?? 0) : undefined, exec,
          ask: o.ask, answer: o.answer, link: o.link, drill: o.drill ? { ...o.drill } : undefined, short: o.short,
          simple: o.simple, deep: o.deep, analogy: o.analogy ? { ...o.analogy } : undefined, cite, P });
        return T;
      },
      emit(outFile) {
        if (!steps.length) throw new Error('no steps');
        if (!opt.variant || !opt.scale) throw new Error('trace({variant, scale}) are required: the page header must say which build variant this is and that the values are toy values');
        if (steps.some(s => s.exec === 'model') && !opt.model) throw new Error("this page has exec:'model' steps: trace({model}) must name the specification or hardware behaviour the model follows (e.g. 'NVMe Base Specification 2.0, §3.5')");
        const layered = steps.filter(s => s.simple).length;
        if (layered && layered < steps.length) throw new Error(`Feynman layers: ${steps.length - layered} step(s) have no {simple} (${steps.filter(s => !s.simple).map(s => s.short || s.line).join(', ')}) — every step of a layered page starts with its one-sentence version`);
        if (layered && !opt.gist) throw new Error('Feynman layers: trace({gist}) is required — the whole page in one plain sentence');
        if (opt.gist && !layered) throw new Error('trace({gist}) is set but no step has {simple}');
        if (opt.gist && /<code\b/i.test(opt.gist)) throw new Error('trace({gist}): no <code> identifiers in the one-sentence version of the page');
        for (const w of lengthWarnings(opt.gist, steps)) console.log('  note: ' + w);
        if (!layered) console.log('  note: no Feynman layers (gist/simple) on this page — see references/teaching.md');
        const outDir = path.dirname(path.resolve(outFile));
        // drill: resolve to a link if the target page exists, else leave pending
        for (const s of steps) {
          if (!s.drill) continue;
          const target = path.join(outDir, s.drill.page);
          s.drill.href = fs.existsSync(target) ? stepOf(target, s.drill.short) : null; // stepOf throws if the step is missing
        }
        const outFns = {};
        for (const [k, F] of Object.entries(fns)) {
          if (!F.used.length) continue;
          // whole function if small, otherwise windows around the anchors that are used
          let ranges = [];
          if (F.end - F.start <= 140) ranges = [[F.start, F.end]];
          else {
            for (const n of [...new Set(F.used)].sort((x, y) => x - y)) {
              const a = Math.max(F.start, n - 7), b = Math.min(F.end, n + 9);
              const last = ranges[ranges.length - 1];
              if (last && a <= last[1] + 6) last[1] = Math.max(last[1], b); else ranges.push([a, b]);
            }
            if (ranges[0][0] > F.start) ranges.unshift([F.start, Math.min(F.start + 2, ranges[0][0] - 1)]);
          }
          const lines = {}, off = [];
          for (const [a, b] of ranges) for (let n = a; n <= b; n++) { lines[n] = F.src.lines[n - 1].replace(/\t/g, '    '); if (F.src.off[n]) off.push(n); }
          outFns[k] = { name: F.name, file: F.file, abs: F.src.abs, lines, off };
        }
        const files = [...new Set(Object.values(fns).filter(f => f.used.length).map(f => f.file))];
        const count = Object.fromEntries(EXEC.map(e => [e, steps.filter(s => s.exec === e).length]));
        const D = {
          v: 3, kind, title: opt.title, lanes: opt.lanes || null, panels, fns: outFns, steps,
          meta: {
            encoding: ENC,
            ...gitStamp(files),
            generated: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' '),
            variant: opt.variant, scale: opt.scale, gist: opt.gist || null, model: opt.model || null, notes: opt.notes || [], up: opt.up || null, files,
            config: CONFIG, count,
          },
        };
        const html = fs.readFileSync(template, 'utf8').replace('/*__TRACE__*/null', () => JSON.stringify(D).replace(/</g, '\\u003c'));
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(outFile, html);
        const pend = steps.filter(s => s.drill && !s.drill.href).length;
        console.log(`${path.basename(outFile)}: ${kind}, steps=${steps.length} (${EXEC.filter(e => count[e]).map(e => `${e}=${count[e]}`).join(', ')})` +
          ` anchors=${Object.keys(anchors).length}${pend ? ` drill-pending=${pend}` : ''} size=${(html.length / 1024).toFixed(0)}KB`);
        return T;
      },
    };
    return T;
  }

  // Source access for other generators (used by the code-story skill). Additive: trace() does not use it.
  //   load(rel)               -> { rel, abs, lines, off }  (off[n] = line n is in a #if block known not to be compiled)
  //   find(file, text, near?) -> line of `text` (unique, or nearest to `near`); throws like cite
  //   fnEnd(file, start)      -> closing-brace line of the function whose signature is at `start`
  //   cite(c, at)             -> resolved cite list, same rules and output as step({cite})
  //   meta(files)             -> { branch, commit, dirty, generated, config, files } for a page header
  const source = {
    load: loadFile,
    find(file, text, near, at = 'find') { return resolveCites([file, text, near], at)[0].line; },
    fnEnd(file, start) { return findEnd(loadFile(file), start, `${file}:${start}`); },
    cite: resolveCites,
    meta(files = []) {
      return {
        ...gitStamp(files),
        generated: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' '),
        config: CONFIG, files,
      };
    },
  };

  return { trace, stepOf, hex, dsWalk, ROOT, FLAGS, ppEval, isDefined, source };
}

// Feynman layers on a step: simple (layer 1, plain, no identifiers), text (layer 2), deep (layer 3), optional analogy.
function layerErrors(o) {
  const e = [];
  if (o.simple != null) {
    if (typeof o.simple !== 'string' || !o.simple.trim()) e.push('simple must be a non-empty string');
    else if (/<code\b/i.test(o.simple)) e.push('simple is the plain one-sentence version: no <code> identifiers (introduce names in the step text)');
  }
  if (o.deep != null && !o.simple) e.push('deep needs simple: layers go simple → text → deep');
  if (o.analogy != null) {
    if (!o.simple) e.push('analogy belongs to the simple layer: add simple');
    if (!o.analogy || !o.analogy.text || !o.analogy.limit) e.push('analogy needs {text, limit}: say where the analogy stops being true');
  }
  return e;
}

// Rough reading length of a plain sentence: each CJK character counts 1, each run of Latin letters/digits counts 1.
const plainLen = h => { const t = String(h || '').replace(/<[^>]*>/g, ''); return (t.match(/[぀-ヿ㐀-鿿]/g) || []).length + (t.match(/[A-Za-z0-9_]+/g) || []).length; };
const SIMPLE_MAX = 45, GIST_MAX = 80;
function lengthWarnings(gist, steps) {
  const w = [];
  if (gist && plainLen(gist) > GIST_MAX) w.push(`gist is ${plainLen(gist)} units long (aim for ≤ ${GIST_MAX}): the page in one breath`);
  for (const s of steps) if (s.simple && plainLen(s.simple) > SIMPLE_MAX)
    w.push(`step "${s.short || s.line}": simple is ${plainLen(s.simple)} units long (aim for ≤ ${SIMPLE_MAX}): one plain sentence, details go to the text`);
  return w;
}
// Overlap of two short texts (character bigrams, tags and punctuation removed; works for CJK and Latin): 0 = nothing shared, 1 = same.
function similarity(a, b) {
  const grams = h => {
    const t = String(h || '').replace(/<[^>]*>/g, '').toLowerCase().replace(/[\s\p{P}]+/gu, ''), g = new Map();
    for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); }
    return g;
  };
  const A = grams(a), B = grams(b);
  let both = 0, n = 0;
  for (const [k, c] of A) { both += Math.min(c, B.get(k) || 0); n += c; }
  for (const c of B.values()) n += c;
  return n ? (2 * both) / n : 0;
}

const hex = (v, w = 4) => Number(v).toString(16).toUpperCase().padStart(w, '0');
module.exports = { project, stepOf, readTrace, hex, dsWalk, layerErrors, lengthWarnings, similarity, layoutIndex, diagramErrors, dsErrors, parseConfig, sha1, LINK_KINDS, BOX_KINDS, EXEC };
