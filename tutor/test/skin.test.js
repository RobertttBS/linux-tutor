// 視覺風格（路線圖）：每一頁只多一個樣式檔，圖和字型都在自己的網站，首頁的路線圖和 OUTLINE.md 對得上。不用瀏覽器
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { REPO } = require('../lib/page');
const { SKIN, build, audit, parts } = require('../../tools/build-site');
const { run, contrast } = require('../../tools/skin-tokens');

const DIR = path.join(REPO, 'site/skins', SKIN), read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
const css = read('skin.css'), MAP = fs.readFileSync(path.join(REPO, 'tools/home-map.py'), 'utf8');
const count = Object.keys(parts(fs.readFileSync(path.join(REPO, 'OUTLINE.md'), 'utf8'))).length;

test('建置：每一頁剛好載入一次，而且只給螢幕用；圖和字型都帶內容版本；少一個版本就擋下', t => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'skin-')), 'dist'); t.after(() => fs.rmSync(path.dirname(out), { recursive: true, force: true }));
  build({ out });
  const pages = fs.readdirSync(out, { recursive: true }).map(String).filter(f => f.endsWith('.html')); assert.ok(pages.length > 200);
  for (const f of pages) assert.equal(fs.readFileSync(path.join(out, f), 'utf8').match(new RegExp(`<link rel="stylesheet" href="/site/skins/${SKIN}/skin\\.css\\?v=\\w{12}" media="screen">\n</head>`, 'g'))?.length, 1, f);
  const file = path.join(out, 'site/skins', SKIN, 'skin.css'), built = fs.readFileSync(file, 'utf8');
  for (const [, u, v] of built.matchAll(/url\(([\w-]+\.\w+)(\?v=\w{12})?\)/g)) { assert.ok(v, `${u} 沒有內容版本`); assert.deepEqual(fs.readFileSync(path.join(path.dirname(file), u)), fs.readFileSync(path.join(DIR, u)), `${u} 複製後要一樣`); }
  assert.ok(fs.existsSync(path.join(out, 'LICENSES/OFL-1.1')), '字型的授權要一起發佈');
  fs.writeFileSync(file, built.replace(/art\.svg\?v=\w+/, 'art.svg')); assert.throws(() => audit(out), /art\.svg 沒有內容版本/);
});
test('樣式檔：不連別的網站；引用的檔案都在；要求減少動態時換成不會動的圖', () => {
  const own = css.replace(/url\("data:[^"]*"\)/g, '');
  assert.doesNotMatch(own, /url\(["']?(https?:)?\/\/|@import/);
  for (const [, u] of own.matchAll(/url\(["']?([^"')]+)/g)) assert.ok(fs.existsSync(path.join(DIR, u)), u);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{[^}]*--a1:url\(still\.svg\)/);
  for (const f of ['still.svg', 'still-dark.svg']) assert.doesNotMatch(read(f), /<animate|@keyframes/, f);
});
test('路線圖：一章一站，一部一條線，線的顏色和章節清單相同', () => {
  const of = parts(fs.readFileSync(path.join(REPO, 'OUTLINE.md'), 'utf8')), groups = [...new Set(Object.values(of))].map(p => Object.keys(of).filter(n => of[n] === p).map(Number));
  assert.deepEqual([...MAP.matchAll(/^ {4}\('#\w{6}', '[^']+', \[([\d, ]+)\], \[/gm)].map(m => m[1].split(',').map(Number)), groups, 'tools/home-map.py 的 LINES 要照 OUTLINE.md 的分部');
  const vars = [...css.matchAll(/--l\d:(?:light-dark\((#\w{6}),(#\w{6})\)|(#\w{6}))/g)].map(m => (m[3] ? [m[3], m[3]] : [m[1], m[2]])); assert.equal(vars.length, groups.length);
  for (const [i, f] of [[0, 'art.svg'], [1, 'art-dark.svg'], [0, 'still.svg'], [1, 'still-dark.svg']]) {
    assert.deepEqual([...read(f).matchAll(/<text[^>]*>(\d+)<\/text>/g)].map(m => Number(m[1])).sort((a, b) => a - b), Array.from({ length: count }, (_, n) => n + 1), f);
    assert.deepEqual([...read(f).matchAll(/stroke="(#\w{6})" stroke-width="14"/g)].map(m => m[1]), vars.map(v => v[i]), f);
  }
});
test('文字對比：基本顏色照 WCAG AA；各條線上的字也夠', () => {
  assert.deepEqual(run({ write: false }), []);
  const l = Object.fromEntries([...css.matchAll(/--l(\d):(?:light-dark\((#\w{6}),(#\w{6})\)|(#\w{6}))/g)].map(m => [m[1], m[4] ? [m[4], m[4]] : [m[2], m[3]]]));
  const rows = [...css.matchAll(/\.part:nth-child\(\d of \.part\)~li\{--l:var\(--l(\d)\);--on:(?:light-dark\((#\w+),(#\w+)\)|(#\w+))\}/g)]; assert.equal(rows.length, 9);
  for (const [, n, a, b, one] of rows) [0, 1].forEach(i => { const c = contrast(l[n][i], one || [a, b][i]); assert.ok(c >= 4.5, `--l${n} ${['淺色', '深色'][i]}只有 ${c.toFixed(2)}`); });
});
