#!/usr/bin/env node
// 由幾個主要顏色算出一套完整的顏色變數，並保證文字對比。結果寫進 site/skins/<風格>/skin.css 最前面的 tokens 區塊。
//   node tools/skin-tokens.js          全部重算
//   node tools/skin-tokens.js --check  只檢查對比和區塊是不是最新，不寫檔
// 改顏色：改同資料夾的 palette.json，再執行一次。tokens 區塊以外的 CSS 直接改 skin.css。
'use strict';
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '../site/skins');

const rgb = h => { h = h.slice(1); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const hex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** 把 color 往黑或白推，直到和每一個底色的對比都夠 */
function readable(color, bases, min) {
  const to = lum(bases[0]) > 0.35 ? '#000000' : '#ffffff';
  for (let t = 0; t <= 1; t += 0.02) { const c = mix(color, to, t); if (bases.every(b => contrast(c, b) >= min)) return c; }
  return to;
}

function side(p, dark) {
  const h = { good: '#1f9d55', moved: '#2f6fdd', need: '#e0a100', bad: '#d93636', pool: '#8a45e6', ...p.hue };
  const f = p.fill ?? (dark ? 0.24 : 0.14), t = {};
  Object.assign(t, { bg: p.bg, panel: p.panel, ink: p.ink });
  const soft = p.soft || mix(p.panel, p.accent, dark ? 0.2 : 0.12), code = p.code || p.panel;
  const active = p.active || mix(code, h.need, dark ? 0.26 : 0.28);
  t.ink2 = readable(p.ink2 || mix(p.ink, p.bg, 0.16), [p.bg, p.panel, soft], 6);
  t.mute = readable(p.mute || mix(p.ink, p.bg, 0.4), [p.bg, p.panel], 4.8);
  t.line = p.line; t.accent = readable(p.accent, [p.bg, p.panel, soft], 4.6); t['accent-soft'] = soft;
  for (const k of ['good', 'moved', 'need', 'bad', 'pool']) { t[k] = mix(p.panel, h[k], f); t[`${k}-ink`] = readable(h[k], [t[k], p.panel, p.bg], 5); }
  t.ff = mix(p.panel, p.ink, 0.07); t['ff-ink'] = readable(mix(p.ink, p.bg, 0.4), [t.ff, code], 4.8);
  t['code-bg'] = code; t.active = active;
  t.chg = readable(h.need, [p.panel, active], 3); t.lit = mix(h.need, p.panel, dark ? 0.62 : 0.25);
  const pair = (n, hue, k = 0.1) => { t[`${n}-f`] = mix(p.panel, hue, dark ? k + 0.1 : k); t[`${n}-s`] = readable(hue, [t[`${n}-f`], p.panel], 3); };
  pair('code', h.moved); pair('hw', p.hw || '#a8874a', 0.16); pair('mem', p.mem || '#1fa396'); pair('stack', p.mute || p.ink, 0.07); pair('reg', p.mute || p.ink, 0.01);
  t.ptr = t.ink2;
  const e = c => readable(c, [p.panel], 4.6);
  Object.assign(t, { 'e-call': t.ink2, 'e-data': e(h.moved), 'e-drop': e(h.bad), 'e-pass': e(h.good), 'e-redirect': e(h.pool), 'e-back': t.mute });
  const tk = { kw: h.pool, str: h.good, com: t['ff-ink'], num: h.need, pp: p.mem || '#1fa396', ty: h.moved, ...p.tk };
  for (const [k, v] of Object.entries(tk)) t[`tk-${k}`] = readable(v, [code, active], 4.6);
  Object.assign(t, { box: mix(p.panel, p.ink, 0.02), box2: mix(p.panel, p.ink, 0.05), 'bus-f': t.ff });
  const k = { call: t.ink2, mem: p.mem || '#1fa396', mmio: h.moved, cfg: h.good, dma: h.pool, irq: h.bad, sig: t.mute };
  for (const [n, v] of Object.entries(k)) t[`k-${n}`] = readable(v, [p.panel], 3.2);
  // 逐步動畫圖
  const a = { bg: p.bg, panel: p.panel, ink: p.ink, mute: t.ink2, line: p.line, active: t.active };
  a['accent-fill'] = mix(p.panel, p.fig || p.accent, dark ? 0.24 : 0.12); a.accent = readable(p.fig || p.accent, [a['accent-fill'], p.panel], 5.5); a['accent-stroke'] = readable(p.fig || p.accent, [a['accent-fill'], p.panel], 3);
  a['plain-fill'] = mix(p.panel, p.ink, 0.03); a['plain-stroke'] = readable(mix(p.ink, p.panel, 0.5), [p.panel], 3);
  for (const [n, c] of [['ok', h.good], ['warn', h.need]]) { a[`${n}-fill`] = mix(p.panel, c, dark ? 0.24 : 0.14); a[`${n}-stroke`] = readable(c, [a[`${n}-fill`], p.panel], 3); a[`${n}-ink`] = readable(c, [a[`${n}-fill`], p.panel], 5.5); }
  a.chg = readable(h.need, [p.panel], 4.6);
  a['red-fill'] = readable(h.bad, ['#ffffff'], 5); a['red-stroke'] = dark ? mix(h.bad, '#ffffff', 0.35) : mix(a['red-fill'], '#000000', 0.3); a['red-ink'] = '#ffffff'; a['red-text'] = readable(h.bad, [p.panel], 5);
  a['blk-fill'] = dark ? mix(p.bg, '#000000', 0.5) : p.ink; a['blk-stroke'] = dark ? t.mute : p.ink; a['blk-ink'] = readable('#ffffff', [a['blk-fill']], 7);
  a['mute-fill'] = t.ff; a['mute-stroke'] = readable(t.mute, [t.ff], 3);
  for (const [n, v] of Object.entries(a)) t[`af-${n}`] = v;
  return t;
}

/** 字和底的配對：要達到的對比 */
const PAIRS = [['ink', 'bg', 7], ['ink', 'panel', 7], ['ink2', 'panel', 4.5], ['ink2', 'bg', 4.5], ['mute', 'panel', 4.5], ['mute', 'bg', 4.5], ['accent', 'panel', 4.5], ['accent', 'bg', 4.5], ['accent', 'accent-soft', 4.5], ['ink', 'accent-soft', 4.5], ['panel', 'accent', 4.5],
  ...['good', 'moved', 'need', 'bad', 'pool', 'ff'].flatMap(k => [['ink', k, 4.5], [`${k}-ink`, k, 4.5]]), ['ink', 'active', 4.5], ['ink', 'lit', 4.5],
  ...['kw', 'str', 'com', 'num', 'pp', 'ty'].flatMap(k => [[`tk-${k}`, 'code-bg', 4.5], [`tk-${k}`, 'active', 4.5]]),
  ['af-accent', 'af-accent-fill', 4.5], ['af-ok-ink', 'af-ok-fill', 4.5], ['af-warn-ink', 'af-warn-fill', 4.5], ['af-red-ink', 'af-red-fill', 4.5], ['af-blk-ink', 'af-blk-fill', 4.5], ['ink2', 'af-mute-fill', 4.5], ['ink', 'af-plain-fill', 4.5],
  ['ink', 'code-f', 4.5], ['ink', 'hw-f', 4.5], ['ink', 'mem-f', 4.5], ['ink', 'stack-f', 4.5]];
const problems = t => PAIRS.filter(([a, b, min]) => contrast(t[a], t[b]) < min).map(([a, b, min]) => `--${a} 在 --${b} 上只有 ${contrast(t[a], t[b]).toFixed(2)}，要 ${min}`);

const START = '/* tokens:start 由 tools/skin-tokens.js 產生，不要手改 */', END = '/* tokens:end */';
/** 深淺色跟原本一樣：先看讀者按的「主題」，沒按過就跟系統。插圖也跟著換；要求減少動態效果時用不動的圖 */
const HEAD = `:root:root:root{color-scheme:light dark;--a1:url(art.svg);--a2:url(art-dark.svg);--art:var(--a1)}
@media(prefers-reduced-motion:reduce){:root:root:root{--a1:url(still.svg);--a2:url(still-dark.svg)}}
@media(prefers-color-scheme:dark){:root:root:root:not([data-theme=light]){--art:var(--a2)}}
:root:root:root[data-theme=light]{color-scheme:light} :root:root:root[data-theme=dark]{color-scheme:dark;--art:var(--a2)}
`;
function block(pal) {
  const l = side(pal.light, false), d = side(pal.dark, true);
  const rows = Object.keys(l).map(k => `--${k}:light-dark(${l[k]},${d[k]})`);
  const out = []; for (let i = 0; i < rows.length; i += 5) out.push('  ' + rows.slice(i, i + 5).join('; ') + ';');
  return { css: `${START}\n${HEAD}:root:root:root{\n${out.join('\n')}\n}\n${END}`, bad: [...problems(l).map(s => `淺色：${s}`), ...problems(d).map(s => `深色：${s}`)] };
}

function run({ write }) {
  const errors = [];
  for (const id of fs.readdirSync(DIR).filter(d => fs.existsSync(path.join(DIR, d, 'palette.json'))).sort()) {
    const { css, bad } = block(JSON.parse(fs.readFileSync(path.join(DIR, id, 'palette.json'), 'utf8')));
    errors.push(...bad.map(s => `${id} ${s}`));
    const file = path.join(DIR, id, 'skin.css'), old = fs.readFileSync(file, 'utf8'), a = old.indexOf(START), b = old.indexOf(END);
    if (a < 0 || b < 0) { errors.push(`${id} 的 skin.css 沒有 tokens 區塊`); continue; }
    const next = old.slice(0, a) + css + old.slice(b + END.length);
    if (next !== old) { if (write) fs.writeFileSync(file, next); else errors.push(`${id} 的 tokens 不是最新的，請跑 node tools/skin-tokens.js`); }
  }
  return errors;
}
if (require.main === module) {
  const bad = run({ write: !process.argv.includes('--check') });
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; } else console.log('✓ 每一種風格的顏色都是最新的，文字對比都夠');
}
module.exports = { run, block, contrast, DIR };
