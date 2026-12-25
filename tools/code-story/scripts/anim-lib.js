// 圖型 anim / tree / timeline 的檢查與單頁輸出。
// validate() 的欄位規則來自 anim-figure skill 的 scripts/lib.js；另外加上重疊、箭頭穿過物件、原始碼比對三種檢查。
// 欄位說明在 references/api.md「anim、tree、timeline」。
'use strict';
const fs = require('fs');
const path = require('path');
const ASSETS = path.join(__dirname, '..', 'assets');
const { stateAt, estTextWidth, itemBox, edgeGeom } = require('../assets/anim-player.js');
const TYPES = ['anim', 'tree', 'timeline'];

const TOP_KEYS = new Set(['title', 'alt', 'width', 'height', 'legend', 'code', 'items', 'edges', 'hidden', 'steps', 'hot', 'type', 'id', 'caption', 'walk']);
const CODE_KEYS = new Set(['cite', 'lines', 'src', 'abs']);
const EDGE_KEYS = new Set(['from', 'to', 'label', 'dashed']);
const STEP_KEYS = new Set(['say', 'line', 'set', 'show', 'hide', 'hot']);
const SET_KEYS = new Set(['x', 'y', 'w', 'h', 'r', 'label', 'sub', 'tone']);
const SHAPES = new Set(['circle', 'box', 'tri', 'bar', 'vline', 'text']);
const TONES = new Set(['plain', 'accent', 'ok', 'warn', 'red', 'black', 'mute']);
const ANCHORS = new Set(['start', 'middle', 'end']);

const SHAPE_KEYS = {
  circle: new Set(['shape', 'x', 'y', 'r', 'label', 'sub', 'tone']),
  box: new Set(['shape', 'x', 'y', 'w', 'h', 'label', 'sub', 'tone']),
  tri: new Set(['shape', 'x', 'y', 'w', 'h', 'label', 'tone']),
  bar: new Set(['shape', 'x', 'y', 'w', 'h', 'label', 'tone']),
  vline: new Set(['shape', 'x', 'y', 'h', 'label', 'tone']),
  text: new Set(['shape', 'x', 'y', 'size', 'anchor', 'label', 'tone']),
};

function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isPosNum(v) {
  return isFiniteNum(v) && v > 0;
}

function checkJson(val, loc, errs, seen) {
  if (val === null || typeof val === 'string' || typeof val === 'boolean') return;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) errs.push(`${loc}: non-finite number (${val}) is not JSON-serialisable`);
    return;
  }
  if (typeof val === 'function' || typeof val === 'symbol' || typeof val === 'bigint') {
    errs.push(`${loc}: ${typeof val} is not JSON-serialisable`);
    return;
  }
  if (typeof val === 'undefined') {
    errs.push(`${loc}: undefined is not JSON-serialisable`);
    return;
  }
  if (seen.has(val)) {
    errs.push(`${loc}: circular reference is not JSON-serialisable`);
    return;
  }
  seen.add(val);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) checkJson(val[i], `${loc}[${i}]`, errs, seen);
  } else if (isPlainObject(val)) {
    for (const k of Object.keys(val)) checkJson(val[k], `${loc}.${k}`, errs, seen);
  } else {
    errs.push(`${loc}: non-plain object is not JSON-serialisable`);
  }
  seen.delete(val);
}

function checkUnknown(obj, allowed, loc, errs) {
  for (const k of Object.keys(obj)) {
    if (!allowed.has(k)) errs.push(`${loc}: unknown field "${k}"`);
  }
}

function checkIdList(arr, loc, validIds, errs) {
  if (!Array.isArray(arr)) {
    errs.push(`${loc}: must be an array of ids`);
    return;
  }
  for (let i = 0; i < arr.length; i++) {
    const id = arr[i];
    if (typeof id !== 'string') {
      errs.push(`${loc}[${i}]: id must be a string`);
    } else if (!validIds.has(id)) {
      errs.push(`${loc}[${i}]: unknown id "${id}"`);
    }
  }
}

function validate(spec) {
  const errs = [];
  if (!isPlainObject(spec)) return ['spec must be a plain object'];
  if (!TYPES.includes(spec.type)) return [`type must be one of ${TYPES.join(', ')}`];
  const still = spec.type !== 'anim';
  if (still) {
    if (spec.steps) return [`${spec.type} is static: remove steps (use type 'anim' for a figure that changes)`];
    if (spec.hidden) return [`${spec.type} is static: remove hidden items instead of hiding them`];
    spec = { ...spec, steps: [{ say: '-', hot: spec.hot || [] }] };
  } else if (spec.hot) return ['hot belongs to a step'];

  checkJson(spec, 'spec', errs, new WeakSet());
  checkUnknown(spec, TOP_KEYS, 'spec', errs);

  if (typeof spec.title !== 'string' || !spec.title.trim()) errs.push('title: required non-empty string');
  if (typeof spec.alt !== 'string' || !spec.alt.trim()) errs.push('alt: required non-empty string');
  if (!isFiniteNum(spec.width) || spec.width < 360 || spec.width > 760) {
    errs.push('width: required number in 360–760');
  }
  if (!isPosNum(spec.height)) errs.push('height: required positive number');
  if (spec.legend !== undefined && typeof spec.legend !== 'string') {
    errs.push('legend: must be a string');
  }

  let codeLen = 0;
  if (spec.code !== undefined) {
    if (!isPlainObject(spec.code)) {
      errs.push('code: must be a plain object');
    } else {
      checkUnknown(spec.code, CODE_KEYS, 'code', errs);
      if (spec.code.lines !== undefined) {
        if (!Array.isArray(spec.code.lines)) {
          errs.push('code.lines: must be an array of strings');
        } else {
          codeLen = spec.code.lines.length;
          if (codeLen > 12) errs.push(`code.lines: at most 12 lines (got ${codeLen})`);
          for (let i = 0; i < spec.code.lines.length; i++) {
            if (typeof spec.code.lines[i] !== 'string') errs.push(`code.lines[${i}]: must be a string`);
          }
          if (spec.code.src !== undefined && (!Array.isArray(spec.code.src) || spec.code.src.length !== codeLen)) errs.push('code.src: must be an array as long as code.lines (null = the line is verbatim)');
          if (typeof spec.code.cite !== 'string' || !spec.code.cite.trim()) {
            errs.push('code.cite: required non-empty string when code.lines is present');
          }
        }
      } else if (spec.code.cite !== undefined && typeof spec.code.cite !== 'string') {
        errs.push('code.cite: must be a string');
      }
    }
  }

  const itemIds = new Set();
  const edgeIds = new Set();
  const itemsOk = isPlainObject(spec.items);
  if (!itemsOk) {
    errs.push('items: required plain object');
  } else {
    for (const [id, it] of Object.entries(spec.items)) {
      itemIds.add(id);
      const loc = `items.${id}`;
      if (!isPlainObject(it)) {
        errs.push(`${loc}: must be a plain object`);
        continue;
      }
      if (!SHAPES.has(it.shape)) {
        errs.push(`${loc}.shape: invalid shape "${it.shape}"`);
        continue;
      }
      checkUnknown(it, SHAPE_KEYS[it.shape], loc, errs);
      if (!isFiniteNum(it.x)) errs.push(`${loc}.x: required finite number`);
      if (!isFiniteNum(it.y)) errs.push(`${loc}.y: required finite number`);
      if (it.shape === 'bar' && !isPosNum(it.w)) errs.push(`${loc}.w: required positive number for bar`);
      if (it.shape === 'vline' && !isPosNum(it.h)) errs.push(`${loc}.h: required positive number for vline`);
      if (it.r !== undefined && !isPosNum(it.r)) errs.push(`${loc}.r: must be a positive number`);
      if (it.w !== undefined && !isPosNum(it.w)) errs.push(`${loc}.w: must be a positive number`);
      if (it.h !== undefined && !isPosNum(it.h)) errs.push(`${loc}.h: must be a positive number`);
      if (it.size !== undefined && !isPosNum(it.size)) errs.push(`${loc}.size: must be a positive number`);
      if (it.anchor !== undefined && !ANCHORS.has(it.anchor)) {
        errs.push(`${loc}.anchor: must be start, middle, or end`);
      }
      if (it.label !== undefined && typeof it.label !== 'string') errs.push(`${loc}.label: must be a string`);
      if (it.sub !== undefined && typeof it.sub !== 'string') errs.push(`${loc}.sub: must be a string`);
      if (it.tone !== undefined && !TONES.has(it.tone)) errs.push(`${loc}.tone: invalid tone "${it.tone}"`);
    }
  }

  if (!isPlainObject(spec.edges)) {
    errs.push('edges: required plain object');
  } else {
    for (const [id, e] of Object.entries(spec.edges)) {
      if (itemIds.has(id)) errs.push(`edges.${id}: id collides with item "${id}"`);
      edgeIds.add(id);
      const loc = `edges.${id}`;
      if (!isPlainObject(e)) {
        errs.push(`${loc}: must be a plain object`);
        continue;
      }
      checkUnknown(e, EDGE_KEYS, loc, errs);
      if (typeof e.from !== 'string' || !itemIds.has(e.from)) {
        errs.push(`${loc}.from: unknown item id "${e.from}"`);
      }
      if (typeof e.to !== 'string' || !itemIds.has(e.to)) {
        errs.push(`${loc}.to: unknown item id "${e.to}"`);
      }
      if (e.label !== undefined && typeof e.label !== 'string') errs.push(`${loc}.label: must be a string`);
      if (e.dashed !== undefined && typeof e.dashed !== 'boolean') errs.push(`${loc}.dashed: must be a boolean`);
    }
  }

  const allIds = new Set([...itemIds, ...edgeIds]);
  if (spec.hidden !== undefined) checkIdList(spec.hidden, 'hidden', allIds, errs);

  const stepsOk = Array.isArray(spec.steps);
  if (!stepsOk) {
    errs.push('steps: required array');
  } else {
    if ((spec.steps.length < 2 && !still) || spec.steps.length > 8) {
      errs.push(`steps: must have 2–8 steps (got ${spec.steps.length})`);
    }
    for (let s = 0; s < spec.steps.length; s++) {
      const st = spec.steps[s];
      const loc = `steps[${s}]`;
      if (!isPlainObject(st)) {
        errs.push(`${loc}: must be a plain object`);
        continue;
      }
      checkUnknown(st, STEP_KEYS, loc, errs);
      if (typeof st.say !== 'string' || !st.say.trim()) {
        errs.push(`${loc}.say: required non-empty string`);
      } else if ([...st.say].length > 90) {
        errs.push(`${loc}.say: exceeds 90 characters (${[...st.say].length})`);
      }
      if (st.line !== undefined) {
        if (!Number.isInteger(st.line) || st.line < 0 || st.line >= codeLen) {
          errs.push(`${loc}.line: ${st.line} out of range (code.lines has ${codeLen})`);
        }
      }
      if (st.set !== undefined) {
        if (!isPlainObject(st.set)) {
          errs.push(`${loc}.set: must be a plain object`);
        } else {
          for (const [id, patch] of Object.entries(st.set)) {
            const pLoc = `${loc}.set.${id}`;
            if (!itemIds.has(id)) {
              errs.push(`${pLoc}: unknown item id "${id}"`);
              continue;
            }
            if (!isPlainObject(patch)) {
              errs.push(`${pLoc}: must be a plain object`);
              continue;
            }
            checkUnknown(patch, SET_KEYS, pLoc, errs);
            const shape = spec.items[id] && spec.items[id].shape;
            const allowedForShape = SHAPE_KEYS[shape];
            for (const [k, v] of Object.entries(patch)) {
              if (allowedForShape && !allowedForShape.has(k)) {
                errs.push(`${pLoc}.${k}: field "${k}" not valid for shape "${shape}"`);
              } else if (k === 'x' || k === 'y') {
                if (!isFiniteNum(v)) errs.push(`${pLoc}.${k}: must be a finite number`);
              } else if (k === 'w' || k === 'h' || k === 'r') {
                if (!isPosNum(v)) errs.push(`${pLoc}.${k}: must be a positive number`);
              } else if (k === 'label' || k === 'sub') {
                if (typeof v !== 'string') errs.push(`${pLoc}.${k}: must be a string`);
              } else if (k === 'tone') {
                if (!TONES.has(v)) errs.push(`${pLoc}.${k}: invalid tone "${v}"`);
              }
            }
          }
        }
      }
      if (st.show !== undefined) checkIdList(st.show, `${loc}.show`, allIds, errs);
      if (st.hide !== undefined) checkIdList(st.hide, `${loc}.hide`, allIds, errs);
      if (st.hot !== undefined) checkIdList(st.hot, `${loc}.hot`, allIds, errs);
    }
  }

  // Accumulated per-step checks: viewBox bounds and label/sub overflow.
  if (itemsOk && stepsOk && spec.steps.length > 0 && isFiniteNum(spec.width) && isPosNum(spec.height)) {
    const eps = 0.01;
    for (let s = 0; s < spec.steps.length; s++) {
      let st;
      try {
        st = stateAt(spec, s);
      } catch {
        break;
      }
      for (const [id, it] of Object.entries(st.items)) {
        if (!SHAPES.has(it.shape) || !isFiniteNum(it.x) || !isFiniteNum(it.y)) continue;
        if ((it.shape === 'box' || it.shape === 'tri' || it.shape === 'bar') && (!isPosNum(it.w) || !isPosNum(it.h))) continue;
        if (it.shape === 'circle' && !isPosNum(it.r)) continue;
        if (it.shape === 'vline' && !isPosNum(it.h)) continue;

        const b = itemBox(it);
        if (b.x1 < -eps || b.y1 < -eps || b.x2 > spec.width + eps || b.y2 > spec.height + eps) {
          errs.push(
            `step ${s + 1}: item "${id}" is outside viewBox 0..${spec.width} x 0..${spec.height} ` +
            `(bounds ${b.x1.toFixed(1)},${b.y1.toFixed(1)}..${b.x2.toFixed(1)},${b.y2.toFixed(1)})`
          );
        }

        if (it.shape === 'box' || it.shape === 'circle') {
          const maxW = it.shape === 'box' ? it.w - 8 : it.r * 2;
          const kind = it.shape === 'box' ? `box width-8 (${maxW.toFixed(1)}px)` : `circle diameter (${maxW.toFixed(1)}px)`;
          if (typeof it.label === 'string' && it.label.length) {
            const lw = estTextWidth(it.label, 16);
            if (lw > maxW + eps) {
              errs.push(`step ${s + 1}: item "${id}" label "${it.label}" (~${lw.toFixed(1)}px) overflows ${kind}`);
            }
          }
          if (typeof it.sub === 'string' && it.sub.length) {
            const sw = estTextWidth(it.sub, 13);
            if (sw > maxW + eps) {
              errs.push(`step ${s + 1}: item "${id}" sub "${it.sub}" (~${sw.toFixed(1)}px) overflows ${kind}`);
            }
          }
        }
      }
    }
  }

  if (!errs.length) errs.push(...layoutErrors(spec));
  return errs;
}


// 版面：每一步都檢查。先略過「一個完整包住另一個」（外框是刻意的）。
function layoutErrors(spec) {
  const out = new Set();
  const name = id => `"${id}"${spec.items[id] && spec.items[id].label ? ` (${spec.items[id].label})` : ''}`;
  const inside = (a, b) => a.x1 >= b.x1 - 0.5 && a.x2 <= b.x2 + 0.5 && a.y1 >= b.y1 - 0.5 && a.y2 <= b.y2 + 0.5;
  const area = b => (b.x2 - b.x1) * (b.y2 - b.y1);
  spec.steps.forEach((_, s) => {
    const st = stateAt(spec, s);
    const vis = Object.entries(st.items).filter(([, it]) => it.visible && (it.shape !== 'text' || it.label)).map(([id, it]) => ({ id, it, b: itemBox(it) }));
    const solid = vis.filter(v => v.it.shape !== 'vline');
    for (let i = 0; i < solid.length; i++) {
      const A = solid[i];
      if (A.it.shape === 'bar' && A.it.label && A.it.w >= 20 && estTextWidth(A.it.label, 13) > A.it.w - 4) out.add(`step ${s + 1}: bar ${name(A.id)} label is wider than the bar`);
      if (A.it.shape === 'tri' && A.it.label && estTextWidth(A.it.label, 16) > A.it.w * 0.62) out.add(`step ${s + 1}: tri ${name(A.id)} label is wider than the triangle at that height`);
      for (let j = i + 1; j < solid.length; j++) {
        const B = solid[j];
        const w = Math.min(A.b.x2, B.b.x2) - Math.max(A.b.x1, B.b.x1), h = Math.min(A.b.y2, B.b.y2) - Math.max(A.b.y1, B.b.y1);
        if (w <= 1 || h <= 1) continue;
        if (inside(A.b, B.b) || inside(B.b, A.b)) {
          // 被外框包住時：外框的 label 在正中央，不能被蓋住；外框要先畫
          const [o, n] = area(A.b) >= area(B.b) ? [A, B] : [B, A];
          if (o === B) out.add(`step ${s + 1}: ${name(o.id)} contains ${name(n.id)} but is listed later, so it covers it; list the container first`);
          if (o.it.label && o.it.shape !== 'text') {
            const lw = estTextWidth(o.it.label, 16) / 2, L = { x1: o.b.cx - lw, x2: o.b.cx + lw, y1: o.b.cy - 18, y2: o.b.cy + 18 };
            if (Math.min(L.x2, n.b.x2) - Math.max(L.x1, n.b.x1) > 1 && Math.min(L.y2, n.b.y2) - Math.max(L.y1, n.b.y1) > 1) out.add(`step ${s + 1}: ${name(n.id)} covers the label of ${name(o.id)}; give a container no label and add a text item instead`);
          }
          continue;
        }
        if (A.it.shape === 'circle' && B.it.shape === 'circle' && Math.hypot(A.it.x - B.it.x, A.it.y - B.it.y) > A.it.r + B.it.r) continue;
        out.add(`step ${s + 1}: ${name(A.id)} overlaps ${name(B.id)}`);
      }
    }
    const ed = Object.entries(st.edges).filter(([, e]) => e.visible);
    ed.forEach(([id, e], i) => {
      const f = itemBox(st.items[e.from]), t = itemBox(st.items[e.to]);
      if (ed.slice(i + 1).some(([, o]) => o.from === e.to && o.to === e.from)) out.add(`step ${s + 1}: edge "${id}" and its reverse are drawn on the same line; use one edge, or route through separate items`);
      const len = Math.hypot(t.cx - f.cx, t.cy - f.cy); if (!len) return;
      for (const v of solid) {
        if (v.id === e.from || v.id === e.to) continue;
        const holds = p => p.cx > v.b.x1 && p.cx < v.b.x2 && p.cy > v.b.y1 && p.cy < v.b.y2;
        if (holds(f) || holds(t)) continue;                      // 端點就在這個外框裡
        const inEnd = b => inside(v.b, b);
        if (inEnd(f) || inEnd(t)) continue;                      // 物件在端點的外框裡
        for (let k = 0; k <= len; k += 3) {
          const x = f.cx + (t.cx - f.cx) * k / len, y = f.cy + (t.cy - f.cy) * k / len;
          const hit = v.it.shape === 'circle' ? Math.hypot(x - v.it.x, y - v.it.y) < v.it.r - 1 : x > v.b.x1 + 2 && x < v.b.x2 - 2 && y > v.b.y1 + 2 && y < v.b.y2 - 2;
          const triMiss = v.it.shape === 'tri' && Math.abs(x - v.it.x) > (y - v.b.y1) / (v.b.y2 - v.b.y1) * v.it.w / 2;
          if (hit && !triMiss) { out.add(`step ${s + 1}: edge "${id}" runs through ${name(v.id)}`); break; }
        }
      }
      if (e.label) {
        const room = Math.abs(t.cy - f.cy) < 8 ? Math.max(f.x1, t.x1) - Math.min(f.x2, t.x2) : Infinity;
        const m = edgeGeom(e, st.items), hw = estTextWidth(e.label, 13) / 2;
        if (m) {
          const L = { x1: m.lx - hw, x2: m.lx + hw, y1: m.ly - 7, y2: m.ly + 7 };
          if (L.x1 < -4 || L.x2 > spec.width + 4 || L.y1 < -4 || L.y2 > spec.height + 4) out.add(`step ${s + 1}: edge "${id}" label "${e.label}" is outside the drawing`);
          for (const v of solid) {
            if (v.it.shape === 'box' && !v.it.label || inside(f, v.b) && inside(t, v.b)) continue;   // 外框
            if (Math.min(L.x2, v.b.x2) - Math.max(L.x1, v.b.x1) > 3 && Math.min(L.y2, v.b.y2) - Math.max(L.y1, v.b.y1) > 3) out.add(`step ${s + 1}: edge "${id}" label "${e.label}" overlaps ${name(v.id)}`);
          }
        }
        if (estTextWidth(e.label, 13) > room) out.add(`step ${s + 1}: edge "${id}" label "${e.label}" is wider than the gap between its ends`);
      }
    });
  });
  return [...out];
}

// 圖裡的程式碼行必須是檔案裡的一整行（忽略縮排與連續空白）。省略或加了註解的行，在 code.src 同一格放原文
// （字串，或多行原文的陣列）。getLines(cite) 回傳檔案各行，檔案不存在回傳 null。
const norm = s => String(s).replace(/\s+/g, ' ').trim();
function codeErrors(spec, getLines) {
  if (!spec.code || !spec.code.lines) return [];
  const L = getLines(spec.code.cite);
  if (!L) return [`code.cite ${spec.code.cite}: file not found`];
  const have = new Set(L.map(norm)), out = [];
  spec.code.lines.forEach((l, i) => {
    const raw = spec.code.src && spec.code.src[i];
    if (raw == null && !norm(l)) return;
    for (const x of raw == null ? [l] : [].concat(raw)) if (!have.has(norm(x))) out.push(`code.${raw == null ? 'lines' : 'src'}[${i}] "${norm(x)}" is not a whole line of ${spec.code.cite}${raw == null ? ' (shortened or annotated? put the original line in code.src)' : ''}`);
  });
  return out;
}

const css = () => fs.readFileSync(path.join(ASSETS, 'anim-player.css'), 'utf8');
const js = () => fs.readFileSync(path.join(ASSETS, 'anim-player.js'), 'utf8');
const refIds = f => [...Object.keys(f.items || {}), ...Object.keys(f.edges || {})].map(k => `${f.id}-${k}`);
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');

// 一張圖的所有步驟攤平在同一頁，給 tools/shot.js 截成一張圖
function sheet(spec, { width = 520, theme = 'light', cols = 2 } = {}) {
  const n = spec.steps ? spec.steps.length : 1;
  return `<!doctype html><html data-theme="${theme}"><meta charset="utf-8"><style>${css()}
body{margin:0;padding:12px;background:var(--af-bg);color:var(--af-ink);font:16px/1.6 system-ui,"PingFang TC",sans-serif}
#g{display:grid;grid-template-columns:repeat(${Math.min(cols, n)},${width}px);gap:12px;width:max-content}.af-ctrl{display:none}.no{font-weight:700}</style>
<div id="g"></div><script>${js()}</script><script>const S=${json(spec)};for(let i=0;i<${n};i++){const c=document.createElement('div');c.innerHTML='<div class="no">'+(S.steps?'步驟 '+(i+1):'靜態圖')+'</div><div class="f"></div>';document.getElementById('g').append(c);AnimFigure.mount(c.lastChild,S).seek(i);}</script></html>`;
}

module.exports = { TYPES, validate, codeErrors, css, js, refIds, sheet };
