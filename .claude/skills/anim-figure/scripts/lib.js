'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { stateAt, estTextWidth, itemBox } = require('../assets/player.js');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');

const TOP_KEYS = new Set(['title', 'alt', 'width', 'height', 'legend', 'code', 'items', 'edges', 'hidden', 'steps']);
const CODE_KEYS = new Set(['cite', 'lines']);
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
    if (spec.steps.length < 2 || spec.steps.length > 8) {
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
            `step ${s}: item "${id}" is outside viewBox 0..${spec.width} x 0..${spec.height} ` +
            `(bounds ${b.x1.toFixed(1)},${b.y1.toFixed(1)}..${b.x2.toFixed(1)},${b.y2.toFixed(1)})`
          );
        }

        if (it.shape === 'box' || it.shape === 'circle') {
          const maxW = it.shape === 'box' ? it.w - 8 : it.r * 2;
          const kind = it.shape === 'box' ? `box width-8 (${maxW.toFixed(1)}px)` : `circle diameter (${maxW.toFixed(1)}px)`;
          if (typeof it.label === 'string' && it.label.length) {
            const lw = estTextWidth(it.label, 16);
            if (lw > maxW + eps) {
              errs.push(`step ${s}: item "${id}" label "${it.label}" (~${lw.toFixed(1)}px) overflows ${kind}`);
            }
          }
          if (typeof it.sub === 'string' && it.sub.length) {
            const sw = estTextWidth(it.sub, 13);
            if (sw > maxW + eps) {
              errs.push(`step ${s}: item "${id}" sub "${it.sub}" (~${sw.toFixed(1)}px) overflows ${kind}`);
            }
          }
        }
      }
    }
  }

  return errs;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => (
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
  ));
}

function safeJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function page(spec) {
  const css = fs.readFileSync(path.join(ASSETS_DIR, 'player.css'), 'utf8');
  const js = fs.readFileSync(path.join(ASSETS_DIR, 'player.js'), 'utf8');
  return [
    '<!doctype html>',
    '<html lang="zh-Hant">',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeHtml(spec.title)}</title>`,
    '<style>',
    css,
    '*{box-sizing:border-box}html,body{margin:0;overflow-x:hidden}body{padding:20px;background:var(--bg,var(--af-bg));color:var(--ink,var(--af-ink));font:16px/1.6 system-ui,"PingFang TC",sans-serif}',
    '</style>',
    '<div id="af-root"></div>',
    '<script>',
    js,
    '</script>',
    `<script>window.__fig=AnimFigure.mount(document.getElementById('af-root'),${safeJson(spec)});</script>`,
    '</html>',
  ].join('\n');
}

module.exports = { validate, page, estTextWidth, itemBox };
