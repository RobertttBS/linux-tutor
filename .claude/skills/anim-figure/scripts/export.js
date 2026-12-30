'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

function parseArgs(argv) {
  const opts = { file: null, gif: null, mp4: null, sheet: null, width: 800, theme: 'light' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--gif' || a === '--mp4' || a === '--sheet' || a === '--theme') {
      opts[a.slice(2)] = argv[++i];
    } else if (a === '--width') {
      opts.width = Number(argv[++i]);
    } else if (!a.startsWith('-') && !opts.file) {
      opts.file = a;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!opts.file) throw new Error('Usage: node scripts/export.js out.html [--gif f] [--mp4 f] [--sheet f] [--width 800] [--theme light|dark]');
  if (!opts.gif && !opts.mp4 && !opts.sheet) throw new Error('Specify at least one of --gif, --mp4, or --sheet');
  if (!Number.isFinite(opts.width) || opts.width < 200) throw new Error('--width must be a number >= 200');
  if (opts.theme && opts.theme !== 'light' && opts.theme !== 'dark') throw new Error('--theme must be light or dark');
  return opts;
}

function whichBin(name) {
  try {
    return execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

function findChrome() {
  if (process.env.CHROME) {
    if (fs.existsSync(process.env.CHROME)) return process.env.CHROME;
    throw new Error(`CHROME env points to missing file: ${process.env.CHROME}`);
  }
  const macPath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(macPath)) return macPath;
  return whichBin('google-chrome') || whichBin('chromium');
}

function runFfmpeg(args) {
  execFileSync('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.events = new Map();
    this.openPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error(e.message || 'WebSocket connection failed')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method && this.events.has(msg.method)) {
        for (const fn of this.events.get(msg.method)) fn(msg.params);
      }
    });
  }

  async send(method, params, sessionId) {
    await this.openPromise;
    const id = ++this.seq;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  once(method) {
    return new Promise((resolve) => {
      const list = this.events.get(method) || [];
      const handler = (params) => {
        const idx = list.indexOf(handler);
        if (idx >= 0) list.splice(idx, 1);
        resolve(params);
      };
      list.push(handler);
      this.events.set(method, list);
    });
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

// Runs on every way out, including Ctrl-C and a timeout, so no Chrome or temp dir is left behind.
const live = { proc: null, dir: null };
process.on('exit', () => {
  if (live.proc && live.proc.exitCode === null) { try { live.proc.kill('SIGKILL'); } catch {} }
  if (live.dir) { try { fs.rmSync(live.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} }
});
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(130));

function startChrome(chromePath, userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(chromePath, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-extensions',
      // Otherwise every launch leaves a full Chrome copy in /var/folders/.../X on macOS
      '--disable-features=MacAppCodeSignClone',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    live.proc = proc;

    let stderrBuf = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { proc.kill('SIGKILL'); } catch {}
        reject(new Error(`Chrome did not print DevTools URL within 10s.\n${stderrBuf}`));
      }
    }, 10000);

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ proc, wsUrl: m[1] });
      }
    });
    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    proc.on('exit', (code, sig) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Chrome exited early (code=${code}, signal=${sig}).\n${stderrBuf}`));
      }
    });
  });
}

function buildTimeline(stepCount, sayLengths) {
  const fps = 12;
  const transDur = 0.7;
  const transFrames = Math.round(transDur * fps); // 8 frames (~87.5ms each)
  const frameDur = transDur / transFrames;
  const entries = []; // { t, duration }
  for (let i = 0; i < stepCount; i++) {
    const holdSec = Math.max(1800, 90 * (sayLengths[i] || 0)) / 1000;
    entries.push({ t: i, duration: holdSec });
    if (i < stepCount - 1) {
      for (let f = 1; f < transFrames; f++) {
        entries.push({ t: i + f / transFrames, duration: frameDur });
      }
    }
  }
  return entries;
}

function writeConcatList(dir, prefix, entries, frameMap) {
  const lines = [];
  for (const e of entries) {
    const file = frameMap.get(e.t);
    lines.push(`file '${file.replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${e.duration.toFixed(6)}`);
  }
  const lastFile = frameMap.get(entries[entries.length - 1].t);
  lines.push(`file '${lastFile.replace(/'/g, "'\\''")}'`);
  const listPath = path.join(dir, `${prefix}.txt`);
  fs.writeFileSync(listPath, lines.join('\n') + '\n', 'utf8');
  return listPath;
}

async function captureFrames(cdp, sid, opts, tmpDir, scale, label, times) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: opts.width,
    height: 1200,
    deviceScaleFactor: scale,
    mobile: false,
  }, sid);

  const rectRes = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('.af-fig');
      const r = el.getBoundingClientRect();
      return { x: Math.max(0, r.left), y: Math.max(0, r.top), w: r.width, h: r.height, bottom: r.bottom };
    })()`,
    returnByValue: true,
  }, sid);
  const rect = rectRes.result.value;

  if (rect.bottom + 40 > 1200) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: Math.ceil(rect.bottom + 40),
      deviceScaleFactor: scale,
      mobile: false,
    }, sid);
  }

  const map = new Map();
  let idx = 0;
  for (const t of times) {
    await cdp.send('Runtime.evaluate', {
      expression: `new Promise(res => { window.__fig.seek(${t}); requestAnimationFrame(() => requestAnimationFrame(res)); })`,
      awaitPromise: true,
    }, sid);
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 },
    }, sid);
    const fp = path.join(tmpDir, `${label}_${idx++}.png`);
    fs.writeFileSync(fp, Buffer.from(shot.data, 'base64'));
    map.set(t, fp);
  }
  return map;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const inPath = path.resolve(opts.file);
  if (!fs.existsSync(inPath)) throw new Error(`Input file not found: ${inPath}`);

  const chromePath = findChrome();
  if (!chromePath) {
    throw new Error('Chrome/Chromium not found. Set CHROME env or install Google Chrome / google-chrome / chromium.');
  }
  if (!whichBin('ffmpeg')) {
    throw new Error('ffmpeg not found on PATH.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-export-'));
  live.dir = tmpDir;
  let chromeProc = null;
  let cdp = null;

  try {
    const started = await startChrome(chromePath, path.join(tmpDir, 'profile'));
    chromeProc = started.proc;
    cdp = new CDPClient(started.wsUrl);

    const targets = await cdp.send('Target.getTargets');
    const pageTarget = targets.targetInfos.find((t) => t.type === 'page') || targets.targetInfos[0];
    if (!pageTarget) throw new Error('No page target found in headless Chrome');
    const { sessionId: sid } = await cdp.send('Target.attachToTarget', {
      targetId: pageTarget.targetId,
      flatten: true,
    });

    await cdp.send('Page.enable', {}, sid);
    await cdp.send('Runtime.enable', {}, sid);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: 1200,
      deviceScaleFactor: 2,
      mobile: false,
    }, sid);

    const loadDone = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: pathToFileURL(inPath).href }, sid);
    await loadDone;

    const metaRes = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        if (${JSON.stringify(opts.theme)}) document.documentElement.setAttribute('data-theme', ${JSON.stringify(opts.theme)});
        const style = document.createElement('style');
        style.textContent = '.af-ctrl{display:none!important}';
        document.head.appendChild(style);
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const caps = [...document.querySelectorAll('.af-cap-sizer')].map(el => el.textContent.length);
        return { steps: window.__fig.steps, sayLengths: caps };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    }, sid);
    const meta = metaRes.result.value;
    const timeline = buildTimeline(meta.steps, meta.sayLengths);
    const uniqueTimes = [...new Set(timeline.map((e) => e.t))];

    if (opts.sheet || opts.mp4) {
      const times2x = opts.mp4 ? uniqueTimes : Array.from({ length: meta.steps }, (_, i) => i);
      const frames2x = await captureFrames(cdp, sid, opts, tmpDir, 2, 'f2x', times2x);

      if (opts.sheet) {
        const sheetDir = path.join(tmpDir, 'sheet');
        fs.mkdirSync(sheetDir, { recursive: true });
        for (let i = 0; i < meta.steps; i++) {
          fs.copyFileSync(frames2x.get(i), path.join(sheetDir, `s_${i}.png`));
        }
        const rows = Math.ceil(meta.steps / 2);
        const bg = opts.theme === 'dark' ? '0x12151b' : '0xf6f7f9';
        const outSheet = path.resolve(opts.sheet);
        fs.mkdirSync(path.dirname(outSheet), { recursive: true });
        runFfmpeg([
          '-y', '-start_number', '0', '-i', path.join(sheetDir, 's_%d.png'),
          '-vf', `tile=2x${rows}:padding=16:margin=16:color=${bg}`,
          outSheet,
        ]);
        console.log(`wrote ${opts.sheet}`);
      }

      if (opts.mp4) {
        const listPath = writeConcatList(tmpDir, 'mp4', timeline, frames2x);
        const outMp4 = path.resolve(opts.mp4);
        fs.mkdirSync(path.dirname(outMp4), { recursive: true });
        runFfmpeg([
          '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
          '-vf', 'fps=12,scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
          outMp4,
        ]);
        console.log(`wrote ${opts.mp4}`);
      }
    }

    if (opts.gif) {
      const frames1x = await captureFrames(cdp, sid, opts, tmpDir, 1, 'f1x', uniqueTimes);
      const listPath = writeConcatList(tmpDir, 'gif', timeline, frames1x);
      const outGif = path.resolve(opts.gif);
      fs.mkdirSync(path.dirname(outGif), { recursive: true });
      runFfmpeg([
        '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
        '-vf', 'fps=12,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
        '-loop', '0',
        outGif,
      ]);
      console.log(`wrote ${opts.gif}`);
    }
  } finally {
    if (cdp) cdp.close();
    if (chromeProc && chromeProc.exitCode === null) {
      try { chromeProc.kill('SIGTERM'); } catch {}
      await new Promise((r) => setTimeout(r, 150));
      if (chromeProc.exitCode === null) {
        try { chromeProc.kill('SIGKILL'); } catch {}
      }
    }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
