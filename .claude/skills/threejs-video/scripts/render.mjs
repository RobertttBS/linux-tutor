#!/usr/bin/env node
// 逐格渲染 Three.js 場景為 MP4，或只抽關鍵格檢查。
// 用法：
//   node render.mjs <scene.html> <out.mp4>
//   node render.mjs <scene.html> --frames-only [outdir] [--count N] [--sheet]
// 換參數：PARAMS='{"title":"…"}' node render.mjs …（注入 window.PARAMS）
// 前置：在 skill 根目錄跑過 npm install；本機有 Google Chrome；ffmpeg、ffprobe 在 PATH。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const rawArgs = process.argv.slice(2);
const sheet = rawArgs.includes('--sheet');
let count = 5;
const cleanArgs = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === '--sheet') continue;
  if (rawArgs[i] === '--count' && rawArgs[i + 1]) {
    count = Math.max(2, Math.min(60, Number(rawArgs[++i]) || 5));
    continue;
  }
  cleanArgs.push(rawArgs[i]);
}
const [scene, out, maybeDir] = cleanArgs;
if (!scene || !out) {
  console.error('用法: node render.mjs <scene.html> <out.mp4 | --frames-only> [outdir] [--count N] [--sheet]');
  process.exit(1);
}
const framesOnly = out === '--frames-only';
// 完整渲染後會刪掉 framesDir，所以一律用自己建的暫存目錄，不接受外部路徑。
const framesDir = framesOnly ? resolve(maybeDir ?? 'keyframes') : mkdtempSync(join(tmpdir(), 'threejs-video-'));
mkdirSync(framesDir, { recursive: true });

// CHROME 可指定瀏覽器位置（和 tools/shot.js 相同）；雲端容器常用 root 執行，Chrome 要關 sandbox 才開得起來。
const browser = await puppeteer.launch({
  headless: true,
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
  args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('場景錯誤:', e.message));
if (process.env.PARAMS) await page.evaluateOnNewDocument((p) => { window.PARAMS = p; }, JSON.parse(process.env.PARAMS));
// unpkg 的 three 改由本機 node_modules 供應，離線也能渲染；版本不同才走網路。
const threeDir = fileURLToPath(new URL('../node_modules/three/', import.meta.url));
const threeVersion = JSON.parse(readFileSync(join(threeDir, 'package.json'), 'utf8')).version;
const threePrefix = `https://unpkg.com/three@${threeVersion}/`;
await page.setRequestInterception(true);
page.on('request', (req) => {
  const file = req.url().startsWith(threePrefix) && join(threeDir, new URL(req.url()).pathname.split('/').slice(2).join('/'));
  if (!file || !existsSync(file)) return req.continue();
  return req.respond({
    contentType: 'text/javascript',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: readFileSync(file),
  });
});
page.on('requestfailed', (req) => console.error('載入失敗:', req.url(), req.failure()?.errorText));
await page.goto(pathToFileURL(resolve(scene)).href, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.ready === true, { timeout: 30000 });
const cfg = await page.evaluate(() => window.CONFIG);
await page.setViewport({ width: cfg.width, height: cfg.height, deviceScaleFactor: 1 });

async function shoot(t, path) {
  await page.evaluate((tt) => window.renderFrame(tt), t);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  await page.screenshot({ path });
}

if (framesOnly) {
  const end = cfg.duration - 1 / cfg.fps;
  const times = Array.from({ length: count }, (_, i) => (i / (count - 1)) * end);
  for (let i = 0; i < times.length; i++) {
    const p = `${framesDir}/key-${String(i).padStart(2, '0')}.png`;
    await shoot(times[i], p);
    console.log(p, 't=' + times[i].toFixed(2) + 's');
  }
  if (sheet) {
    const cols = count <= 6 ? count : 6;
    const rows = Math.ceil(count / cols);
    const outSheet = join(framesDir, 'contact-sheet.png');
    const ff = spawnSync('ffmpeg', [
      '-v', 'error', '-y', '-framerate', '1',
      '-i', `${framesDir}/key-%02d.png`,
      '-vf', `scale=360:-1,tile=${cols}x${rows}`,
      '-frames:v', '1', outSheet,
    ], { stdio: 'inherit' });
    if (ff.status !== 0) process.exit(ff.status ?? 1);
    console.log('總覽圖:', outSheet);
  }
} else {
  const total = Math.round(cfg.duration * cfg.fps);
  for (let i = 0; i < total; i++) {
    await shoot(i / cfg.fps, `${framesDir}/${String(i).padStart(5, '0')}.png`);
    if (i % 30 === 0) console.log(`${i}/${total}`);
  }
  const ff = spawnSync('ffmpeg', [
    '-y', '-framerate', String(cfg.fps),
    '-i', `${framesDir}/%05d.png`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-crf', '18',
    resolve(out),
  ], { stdio: 'inherit' });
  rmSync(framesDir, { recursive: true, force: true });
  if (ff.status !== 0) process.exit(ff.status ?? 1);
  const probe = spawnSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,r_frame_rate,nb_frames', '-of', 'csv=p=0', resolve(out),
  ], { encoding: 'utf8' });
  const got = (probe.stdout ?? '').trim();
  const want = `${cfg.width},${cfg.height},${cfg.fps},${total}`;
  const [w, h, rate = '', n] = got.split(',');
  const [num, den] = rate.split('/').map(Number);
  // fps 可能是小數（29.97），ffprobe 給分數，所以用數值比對。
  if (+w !== cfg.width || +h !== cfg.height || +n !== total || !(Math.abs(num / den - cfg.fps) < 0.005)) {
    console.error(`規格不符: 預期 ${want}，實際 ${got || probe.stderr || probe.error}`);
    process.exit(1);
  }
  console.log('規格通過（寬,高,fps,格數）:', got);
  console.log('完成:', resolve(out));
}
await browser.close();
