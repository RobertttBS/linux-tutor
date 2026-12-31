#!/usr/bin/env node
// 在 Mac 上執行一次：把雲端製作影片要用的東西複製到一個新資料夾，給你當私人 repo 的內容。
// 用法：node video/seed.mjs <輸出資料夾>。只複製檔案，不執行 git、不連網。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const R = resolve(dirname(fileURLToPath(import.meta.url)), '..'), SRC = '/Volumes/LinuxSrc/linux';
const KIT = join(homedir(), 'Desktop/youtube-videos/zephyr');
const die = (m) => { console.error('錯誤：' + m); process.exit(1); };
if (!process.argv[2]) die('要給輸出資料夾');
const O = resolve(process.argv[2]);
if (existsSync(O) && readdirSync(O).length) die(`${O} 不是空的，不覆寫`);
if (!existsSync(join(SRC, 'Makefile'))) die('原始碼沒有掛載，先執行 tools/vm.sh --mount');
if (!existsSync(join(KIT, 'kit/tools/say.py'))) die(`找不到 Mac 版工具 ${KIT}/kit`);
const copy = (from, to, filter) => cpSync(from, join(O, to), { recursive: true, dereference: true, filter });
const clean = (p) => !/(^|\/)(node_modules|\.DS_Store|__pycache__)$/.test(p);
mkdirSync(O, { recursive: true });
copy(join(R, 'video'), 'video', clean);
// 教材：只要寫影片用得到的，不要產生的 HTML。
for (const d of ['codestory', 'codeviz']) copy(join(R, d), `ref/${d}`, (p) => clean(p) && !p.endsWith('.html'));
for (const d of ['tutor/bank', 'verify', 'apps', 'builds']) copy(join(R, d), `ref/${d}`, clean);
copy(join(R, 'SPEC.md'), 'ref/SPEC.md');
for (const s of ['gemini-tts-zh', 'threejs-video']) copy(join(R, '.claude/skills', s), `.claude/skills/${s}`, clean);
// Mac 版工具和樣片，給 00-cloud-kit 移植用。辨識模型超過 GitHub 單檔上限，雲端自己下載。
copy(join(KIT, 'kit'), 'kit-mac', (p) => clean(p) && !/\/kit\/model(\/|$)/.test(p));
copy(join(KIT, 'pilot/e1'), 'kit-mac/pilot-e1', (p) => clean(p) && !/\/(build|voice)(\/|$)/.test(p) && !p.endsWith('.mp4'));
copy(join(homedir(), '.claude/skills/gemini-tts-zh/scripts/tts.py'), 'kit-mac/tts.py');
// Linux 原始碼：只複製教材提到的檔案。
const want = new Set(), walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
for (const f of [...walk(join(O, 'ref/codestory')), ...walk(join(O, 'ref/codeviz')), ...walk(join(O, 'ref/tutor')), ...walk(join(O, 'video'))])
  if (/\.(m?js|json|md)$/.test(f)) for (const m of readFileSync(f, 'utf8').matchAll(/[A-Za-z][\w.+-]*(?:\/[\w.+-]+)+/g)) want.add(m[0].replace(/\.+$/, ''));
let n = 0;
for (const f of [...want, 'COPYING', 'Makefile', 'MAINTAINERS']) { const p = join(SRC, f); if (!f.includes('..') && existsSync(p) && statSync(p).isFile()) { copy(p, `src/${f}`); n++; } }
writeFileSync(join(O, 'src/COMMIT'), 'v7.4 87b69755cfd3\n');
// voice/*.wav 存成 FLAC 才進 git；WAV、中間檔和模型都不進。
writeFileSync(join(O, '.gitignore'), ['.DS_Store', '__pycache__/', 'node_modules/', 'model/', 'locks/', '*.wav', '/ch*/e*/build/', '/pilot/e*/build/', ''].join('\n'));
writeFileSync(join(O, 'CLAUDE.md'), '# linux-tutor-video\n\n用 AI 把 linux-tutor 教材做成講解影片。規格在 `video/COMMON.md`，進度在 `STATUS.md`。\n\n- `ref/`、`src/`、`kit-mac/` 唯讀。\n- 只 push 到使用者指定的 branch。不要把任何 key 寫進檔案、log 或 commit。\n');
const files = walk(O), big = files.filter((f) => statSync(f).size > 95e6);
if (big.length) die('有檔案超過 GitHub 上限：' + big.join('、'));
console.log(`完成：${O}\n${files.length} 個檔案，${(files.reduce((a, f) => a + statSync(f).size, 0) / 1e6).toFixed(0)} MB，其中 Linux 原始檔 ${n} 個`);
