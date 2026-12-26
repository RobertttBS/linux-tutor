#!/usr/bin/env node
// 本機家教服務。只接受同一台電腦的連線，不需要安裝套件。
//   node tutor/server.js          用 tutor/.env 的金鑰
//   node tutor/server.js --mock   不用金鑰，用假的模型試流程（只有字幕，沒有聲音）
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { REPO, loadPage, pointTarget, figParts, stepsShowing, evidencePoints } = require('./lib/page');
const { listBanks, loadBank, checkBank, listLessons } = require('./lib/bank');
const { Lesson, ToolError } = require('./lib/engine');
const { buildSetup } = require('./lib/prompt');
const { mintToken, liveUrl } = require('./lib/gemini');
const { saveNote, saveTranscript, unfinished } = require('./lib/note');
const { loadConfig, COURSE } = require('./lib/config');
const { readProgress, readMarks, setMark, clearMarks, suggest, resumeAt, resumeFrom } = require('./lib/progress');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PUBLIC = ['codestory', 'codeviz', 'tutor/web'];

const READER_HOLD_MS = 10000; // 讀者自己操作動畫後，這段時間內家教不換步
const TRANSCRIPT_MAX = 1e6; // 一堂課的逐字稿最多幾個字元；正常上課遠遠用不到
const PLAY_LOST_MS = 60000; // 播放中每一步都會回報。這麼久沒有回報，代表頁面已經關掉或重新整理

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function createServer(cfg) {
  const lessons = new Map(); // id -> { lesson, page, transcript, remote, lastPoint }
  const subscribers = new Set(); // SSE responses
  const waiters = new Map(); // `${id}:${question_id}` -> Set<fn>
  let activeRemote = null, activeLocal = null; // 正在上的課：Claude 版、API key 版
  const localHost = h => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h || '');

  const sendSse = (res, data) => {
    if (res.writableEnded || res.destroyed) { subscribers.delete(res); return; }
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
  const about = ({ bank }) => ({ bank: bank.id, page: bank.page, title: bank.title });
  const broadcast = (x, type, name, result, snap) => {
    if (!x.remote) return;
    const msg = { type, name, result, ...about(x.lesson), lesson: snap };
    for (const res of [...subscribers]) sendSse(res, msg);
  };
  const ALREADY_DELIVERED_DIRECTIVE = '這個結果剛才已經拿到了，不要再回應一次。';
  const CANCELLED_DIRECTIVE = '這一題已經收掉，不用回應。';
  const hasActivity = x => x.lesson.lastQuestion != null || x.lesson.deferred.length > 0 || x.lesson.records.some(r => r.probe || r.confirm.length > 0);
  const formatWaitResult = (x, question_id, base) => {
    if (base.cancelled) return { ...base };
    const at = x.answeredAt.get(question_id);
    const age_seconds = at != null ? Math.max(0, Math.floor((Date.now() - at) / 1000)) : 0;
    if (!x.delivered.has(question_id)) return { ...base, age_seconds };
    const { pointed, next_question, reader_view, ...rest } = base; // 已經回應過，不再附上下一步要用的資料
    return { ...rest, already_delivered: true, age_seconds, directive: ALREADY_DELIVERED_DIRECTIVE };
  };
  const notifyWaiters = (id, question_id, result) => {
    const key = `${id}:${question_id}`;
    const set = waiters.get(key);
    if (!set) return;
    waiters.delete(key);
    for (const fn of [...set]) fn(result);
  };
  const resolveWaiters = (id, question_id, result, { deliverFirst = false } = {}) => {
    const x = lessons.get(id);
    if (!result.already_answered) {
      x.results.set(question_id, result); // 比 wait 早作答時，完整結果留著給它
      x.answeredAt.set(question_id, Date.now());
    }
    if (deliverFirst) x.delivered.add(question_id);
    notifyWaiters(id, question_id, result);
  };
  const cancelWaiters = (id, question_id) => {
    if (!question_id) return;
    const x = lessons.get(id);
    const res = { question_id, cancelled: true, directive: CANCELLED_DIRECTIVE };
    if (!x.results.has(question_id)) x.results.set(question_id, res);
    notifyWaiters(id, question_id, res);
  };

  function serveFile(req, res, pathname) {
    const rel = path.posix.normalize(decodeURIComponent(pathname)).replace(/^\/+/, '');
    // 只開放教材和前端程式。.env、.git、筆記、題庫都不在清單裡。
    const allowed = PUBLIC.some(p => rel === p || rel.startsWith(p + '/')) && !rel.split('/').some(s => s.startsWith('.')) && !rel.includes('\\') && !rel.includes('\0');
    const file = path.join(REPO, rel);
    if (!allowed || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, '找不到這個頁面');
    if (!fs.realpathSync(file).startsWith(fs.realpathSync(REPO) + path.sep)) throw new HttpError(404, '找不到這個頁面');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  }

  function home(res) {
    const lessons = listLessons();
    // 只有一回時不用選，直接打開那一回和家教面板
    if (lessons.length === 1) { res.writeHead(302, { location: `/${lessons[0].page}?tutor` }); return res.end(); }
    const groups = new Map();
    for (const l of lessons) groups.set(l.ch, [...(groups.get(l.ch) || []), l]);
    const html = [...groups.values()].map(g => `<h2>${esc(g[0].chapter)}</h2><ul>${g.map(l => `<li><a href="/${esc(l.page)}?tutor">${l.ch}-${l.no}　${esc(l.title)}</a></li>`).join('')}</ul>`).join('');
    res.writeHead(200, { 'content-type': MIME['.html'] });
    res.end(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${COURSE.name}：家教</title><style>:root{color-scheme:light dark}body{font:18px/1.6 system-ui;max-width:640px;margin:32px auto;padding:0 16px}h2{font-size:18px;margin:28px 0 4px}ul{list-style:none;margin:0;padding:0}a{display:block;min-height:40px;padding:8px 0;box-sizing:border-box;overflow-wrap:anywhere}</style><body><h1>${COURSE.name}：家教</h1><p><a href="/codestory/index.html">看整體學習進度</a></p><p>用 Claude Code 或 Antigravity 上課時，不用在這裡選。直接對它說「開始學習」，它會打開正確的頁面。</p><p>下面的連結是 API key 版，要先設定自己的 Gemini API key：</p>${html}</body></html>`);
  }

  async function readJson(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new HttpError(415, '只接受 JSON');
    // 擋下其他網站從瀏覽器打過來的請求
    const o = req.headers.origin;
    if (o && o !== `http://${req.headers.host}`) throw new HttpError(403, '只接受本機頁面的請求');
    let size = 0; const parts = [];
    for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new HttpError(413, '內容太大'); parts.push(c); }
    let body;
    try { body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { /* 下面一起報錯 */ }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'JSON 格式不對');
    return body;
  }

  const find = id => { const x = lessons.get(id); if (!x) throw new HttpError(404, '這堂課已經不在了，請重新開始'); return x; };

  function endLesson(x, args = {}) {
    if (!x.lesson.ended) {
      const prevPending = x.lesson.pending?.q.id || null;
      // 先存再清狀態：存檔失敗時，這堂課要能照常繼續
      const seen = () => readProgress({ dir: cfg.notesDir }).find(p => p.lesson.id === x.lesson.bank.id);
      let before; // 進度檔壞掉時照樣存筆記
      try { before = seen()?.sections; } catch (e) { console.error(e.message); }
      const file = saveNote({ dir: cfg.notesDir, lesson: x.lesson, page: x.page, before, summary: args.summary, takeaways: Array.isArray(args.takeaways) ? args.takeaways : [] });
      x.lesson.pending = null;
      if (x.remote) x.lastPoint = null;
      const open = unfinished(x.lesson, before);
      x.lesson.ended = { file: path.basename(file), wip: open.length > 0, ...(open.length && { resume: resumeAt(open), review_only: open.every(r => r.status === 'review') }) };
      console.log(`筆記已存：${file}`);
      // 這堂課確認過的節，以這次的結果為準，確認之前在頁面上標的不再算；確認之後自己改的要留著。筆記已經存好，這裡失敗不影響下課
      try { clearMarks(cfg.notesDir, x.lesson.bank.id, m => new Date(m.at) <= x.graded.get(m.n)); } catch (e) { console.error(e.message); }
      // resume：下次從哪一節接著上。和 progress 用同一份資料算，說法才會一致
      try { const p = seen(); if (p?.left.length) Object.assign(x.lesson.ended, { resume: resumeFrom(p), review_only: p.left.every(l => l.status === 'review') }); } catch (e) { console.error(e.message); }
      if (prevPending) cancelWaiters(x.lesson.id, prevPending);
    }
    // 道別在存筆記之後才說，所以每次都用最新的內容重寫這堂課自己的逐字稿
    if (x.transcript.length) x.lesson.ended.transcript = saveTranscript({ dir: cfg.notesDir, note: x.lesson.ended.file, lesson: x.lesson, page: x.page, lines: x.transcript });
    return { saved: true, ...x.lesson.ended };
  }

  const TOOL = {
    show_question: (x, a) => x.lesson.showQuestion(a),
    submit_answer: (x, a) => x.lesson.submitAnswer({ ...a, source: 'voice' }),
    next_section: (x, a) => x.lesson.nextSection(a),
    goto_section: (x, a) => x.lesson.gotoSection(a.section),
    defer_topic: (x, a) => x.lesson.deferTopic(a),
    end_session: (x, a) => ({ ...endLesson(x, a), directive: '筆記已經存好。說一句簡短的道別就停下來。' }),
    point_at: (x, a) => {
      const sec = x.page.sections[x.lesson.section.n - 1];
      const plans = [];
      const locate = (p, at = '') => {
        const fig = sec.blocks[p.block - 1]?.type === 'fig' ? sec.blocks[p.block - 1].fig : null;
        const anim = fig?.type === 'anim' ? fig : null;
        if (!fig || (p.step == null && p.move == null && p.part == null && p.from == null)) {
          if (p.step != null || p.move != null || p.part != null) throw new ToolError(`${at}〔${p.block}〕不是圖，不能指定第幾步或圖上的字`);
          return pointTarget(sec, p.block, p.from, p.to);
        }
        const key = `${x.lesson.section.n}:${p.block}`, seen = x.anims.get(key);
        let step = p.step ?? (anim ? p.from : null), until = p.until ?? (anim ? p.to : null), part = p.part ?? (!anim && p.from != null ? `${p.from}${p.to != null ? `-${p.to}` : ''}` : null);
        if (!anim && (p.step != null || p.move != null)) throw new ToolError(`${at}〔${p.block}〕不是動畫，沒有步數`);
        if (p.move != null) {
          if (!['next', 'prev'].includes(p.move)) throw new ToolError('move 只能是 next 或 prev');
          step = (seen?.step ?? 1) + (p.move === 'next' ? 1 : -1); until = null;
          if (step < 1 || step > anim.steps.length) throw new ToolError(step < 1 ? `${at}動畫已經在第 1 步` : `${at}動畫已經在最後一步（第 ${anim.steps.length} 步）`);
        }
        if (step != null && !(Number.isInteger(step) && step >= 1 && step <= anim.steps.length)) throw new ToolError(`${at}這張動畫只有第 1 到 ${anim.steps.length} 步`);
        const target = pointTarget(sec, p.block, null, null, { step, until, part });
        if (!target) throw new ToolError(`${at}圖上找不到「${part}」。圖上的字：${[...new Set(figParts(fig).map(f => f.label))].join('、').slice(0, 400)}`);
        if (anim && target.parts) {
          // 那一步看不到的東西標了也沒有反應，要讓家教知道
          const lo = target.step ?? seen?.step ?? 1, hi = target.until ?? lo, on = stepsShowing(anim, target.parts);
          if (!on.some(n => n >= lo && n <= hi)) throw new ToolError(`${at}動畫第 ${lo} 步看不到「${part}」，它出現在第 ${on.join('、')} 步。先停在那一步再標`);
        }
        if (target.step) {
          // 讀者剛自己操作過就不換步，頁面改成顯示按鈕
          if (seen?.reader && !(seen.step === target.step && !seen.playing) && Date.now() - seen.at < (seen.playing ? PLAY_LOST_MS : READER_HOLD_MS)) target.held = seen.step;
          else plans.push([key, { step: target.until || target.step }]);
        }
        return target;
      };
      const done = r => { for (const [k, v] of plans) x.anims.set(k, v); return r; };
      if (a.points !== undefined) {
        if (!Array.isArray(a.points) || a.points.length < 1 || a.points.length > 3) {
          throw new ToolError('points 必須是 1 到 3 處的陣列');
        }
        const targets = a.points.map((p, i) => {
          if (!p || typeof p !== 'object') throw new ToolError(`第 ${i + 1} 處格式不正確`);
          const target = locate(p, `第 ${i + 1} 處`);
          if (!target) throw new ToolError(`第 ${i + 1} 處沒有這個編號（${p.block}）。請用這一節教材裡〔〕的編號。`);
          if (target.type === 'code' && p.from != null && !target.lines) {
            throw new ToolError(`第 ${i + 1} 處的行號不在這個區塊`);
          }
          return target;
        });
        if (a.points.some((p, i) => targets[i].step && a.points.some((q, k) => k < i && q.block === p.block && targets[k].step))) throw new ToolError('同一張動畫一次只能停在一步。要講一小段，就給範圍，例如 4:2-4');
        return done({ target: targets[0], targets });
      }
      const target = locate(a);
      if (!target) throw new ToolError('沒有這個編號。請用這一節教材裡〔〕的編號。');
      return done({ target, targets: [target] });
    },
  };

  /** 讀者自己把這一節的動畫停在哪一步，讓家教從他正在看的地方講起 */
  function readerView(x) {
    const out = [];
    for (const [key, v] of x.anims) { const [n, block] = key.split(':').map(Number); if (v.reader && n === x.lesson.section.n) out.push({ block, step: v.step }); }
    return out.length ? out : null;
  }

  /** 記下每一節是什麼時候確認完的，下課時才分得出頁面上的標記是之前還是之後標的 */
  function noteGraded(x, result) {
    if (!result.already_answered && ['passed', 'review'].includes(x.lesson.record.status)) x.graded.set(x.lesson.section.n, Date.now());
  }

  // Claude 上課：作答後立刻標出接下來要講的地方，並先給下一題，讓 Claude 不用再跑指令就能開口
  function prepareReply(x, result, snap) {
    if (!x.remote || result.already_answered) return result;
    // 這一節沒有下一題時，家教會先換到下一節再開口，標了也會馬上被清掉
    const reader = readerView(x);
    let points = snap.upcoming ? evidencePoints(x.page.sections[x.lesson.section.n - 1], x.lesson.evidenceAfter(result)) : [];
    // 讀者正在看的動畫放第一個，畫面才不會捲離他看的地方
    if (points.length && reader) points = [...reader.filter(v => !points.some(p => p.block === v.block)).map(v => ({ block: v.block })), ...points].slice(0, 3);
    if (points.length) {
      x.lastPoint = { ...TOOL.point_at(x, { points }), auto: true };
      broadcast(x, 'tool', 'point_at', x.lastPoint, snap);
      points = points.map((p, i) => ({ ...p, ...(x.lastPoint.targets[i].held && { held: x.lastPoint.targets[i].held }) }));
    }
    return { ...result, ...(points.length && { pointed: points }), ...(reader && { reader_view: reader }), ...(snap.upcoming && { next_question: snap.upcoming }) };
  }

  /** 每一節的進度：下課筆記加上頁面上標的。只列學過和待複習 */
  function progressMap() {
    const out = {}, all = readProgress({ dir: cfg.notesDir });
    for (const p of all) {
      const s = Object.fromEntries([...p.sections].filter(([, v]) => v === 'passed' || v === 'review'));
      if (Object.keys(s).length) out[p.lesson.id] = s;
    }
    // 正在上的課還沒寫成筆記，先併進來。確認之後讀者自己改過的節，以讀者改的為準
    const live = activeRemote && !activeRemote.lesson.ended ? activeRemote : null;
    if (live) {
      const id = live.lesson.bank.id, marks = readMarks(cfg.notesDir)[id] || {};
      for (const [n, at] of live.graded) if (!(marks[n] && new Date(marks[n].at) > at)) out[id] = { ...out[id], [n]: live.lesson.records[n - 1].status };
    }
    const next = suggest(all, live && { bank: live.lesson.bank.id, section: live.lesson.section.n })[0];
    return { progress: out, ...(next && { next: { bank: next.id, n: next.n } }) };
  }

  const API = {
    // 開一堂課
    start({ bank: id, section = 1, remote = false }) {
      if (typeof id !== 'string' || !listBanks().includes(id)) throw new HttpError(400, '這一回還沒有題庫');
      const bank = loadBank(id), page = loadPage(bank.page);
      const err = checkBank(bank, page);
      if (err.length) throw new HttpError(409, `題庫和頁面對不上，請先執行 node tutor/check.js：${err[0]}`);
      const lesson = new Lesson({ id: crypto.randomUUID(), bank, start: Number(section), remote: remote === true });
      // 新課堂確定開得成，才結束舊的。換到另一回時，上過的部分存成筆記
      // API key 版也一樣：讀者可能沒按結束就離開上一頁，之後沒有別的機會存
      const prev = remote === true ? activeRemote : activeLocal;
      let previous;
      if (prev && !prev.lesson.ended && (hasActivity(prev) || (prev.remote && prev.lesson.bank.id !== id))) {
        // 開錯回又馬上換走的，沒有東西可記，不留下空的筆記
        const endRes = hasActivity(prev) ? endLesson(prev) : (prev.lesson.ended = {});
        broadcast(prev, 'tool', 'end_session', endRes, prev.lesson.snapshot());
        if (endRes.file) previous = { bank: prev.lesson.bank.id, file: endRes.file };
      }
      const x = { lesson, page, transcript: [], transcriptSize: 0, remote: remote === true, lastPoint: null, anims: new Map(), graded: new Map(), results: new Map(), answeredAt: new Map(), delivered: new Set() };
      lessons.set(lesson.id, x);
      const snap = lesson.snapshot();
      if (x.remote) { activeRemote = x; broadcast(x, 'start', 'start', snap, snap); } else activeLocal = x;
      return previous ? { ...snap, previous } : snap;
    },
    // 每次連線都換一個新的短期 token；指令和教材鎖在 token 裡，不經過瀏覽器
    async connect({ id, plain = false }) {
      const x = find(id);
      if (x.lesson.ended) throw new HttpError(409, '這堂課已經結束');
      if (!cfg.key) throw new HttpError(503, '還沒有金鑰。請把 tutor/.env.example 複製成 tutor/.env，填好 GEMINI_API_KEY 後重新啟動。');
      const mint = p => mintToken({ cfg, setup: buildSetup({ lesson: x.lesson, page: x.page, cfg, plain: p }) });
      const token = await mint(plain === true).catch(e => {
        // 400 可能是某個選用設定不被接受，拿掉後再試一次
        if (e.googleStatus !== 400 || plain === true) throw e;
        console.warn(`${e.message}。改用最少設定再試一次。`);
        return mint(true);
      });
      return { url: liveUrl(cfg, token), model: `models/${cfg.model}`, lesson: x.lesson.snapshot() };
    },
    // 模型的工具呼叫。規則不允許的動作回傳 error 給模型，不當成伺服器錯誤
    tool({ id, name, args, said }) {
      const x = find(id);
      if (!Object.hasOwn(TOOL, name)) return { result: { error: `沒有這個工具：${name}` }, lesson: x.lesson.snapshot() };
      try {
        if (x.lesson.ended && name !== 'end_session') throw new ToolError('這堂課已經結束');
        const prevPending = x.lesson.pending?.q.id || null;
        const prevProbe = x.lesson.record.probe;
        const result = TOOL[name](x, { ...(args && typeof args === 'object' ? args : {}), said });
        const snap = x.lesson.snapshot();
        if (name === 'show_question') {
          // 收掉的題目可以重出（跳走又跳回來），之前的「已收掉」不能再算數
          if (x.results.get(result.question_id)?.cancelled) x.results.delete(result.question_id);
          if (prevPending && prevPending !== x.lesson.pending?.q.id) cancelWaiters(id, prevPending);
          else if (!prevProbe && x.lesson.record.probe?.level === 'skipped') cancelWaiters(id, x.lesson.record.probe.question_id);
        } else if ((name === 'next_section' || name === 'goto_section') && prevPending && !x.lesson.pending) {
          cancelWaiters(id, prevPending);
        }
        if (x.remote) {
          if (name === 'point_at') x.lastPoint = result;
          else if (((name === 'next_section' || name === 'goto_section') && result.moved) || name === 'end_session') x.lastPoint = null;
          broadcast(x, 'tool', name, result, snap);
        }
        if (name === 'submit_answer') {
          noteGraded(x, result);
          const full = prepareReply(x, result, snap);
          resolveWaiters(id, result.question_id, full, { deliverFirst: true });
          return { result: full, lesson: snap };
        }
        return { result, lesson: snap };
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
        return { result: { error: e.message }, lesson: x.lesson.snapshot() };
      }
    },
    // 使用者在畫面上點選
    answer({ id, question_id, choice }) {
      const x = find(id);
      if (x.lesson.ended) throw new HttpError(409, '這堂課已經結束'); // 筆記已經存了，再作答也不會記下
      const result = x.lesson.submitAnswer({ question_id, choice, source: 'click' });
      noteGraded(x, result);
      const snap = x.lesson.snapshot();
      broadcast(x, 'answer', 'answer', result, snap);
      resolveWaiters(id, result.question_id, prepareReply(x, result, snap));
      return { result, lesson: snap };
    },
    // 讀者在頁面上自己操作動畫；follow 是他按了「跳到家教講的第 n 步」，之後又由家教換步
    viewing({ id, fig, step, playing = false, follow = false }) {
      const x = find(id), blocks = x.page.sections[x.lesson.section.n - 1].blocks;
      const i = blocks.findIndex(b => b.type === 'fig' && b.fig.type === 'anim' && b.fig.id === fig);
      if (i < 0 || !Number.isInteger(step) || step < 1 || step > blocks[i].fig.steps.length) throw new HttpError(400, '這一節沒有這張動畫，或沒有這一步');
      x.anims.set(`${x.lesson.section.n}:${i + 1}`, follow === true ? { step } : { step, reader: true, playing: playing === true, at: Date.now() });
      return {};
    },
    view({ id }) { return { reader_view: readerView(find(id)) }; },
    // 學習進度：讀者自己標，或在頁面上做選擇題
    mark({ bank, n, status, by }) {
      if (!listBanks().includes(bank)) throw new HttpError(400, '這一回還沒有題庫');
      const total = loadBank(bank).sections.length;
      if (!Number.isInteger(n) || n < 1 || n > total || !['passed', 'review', 'open'].includes(status) || !['quiz', 'manual'].includes(by)) throw new HttpError(400, '進度的格式不對');
      setMark(cfg.notesDir, bank, n, status, by);
      return progressMap();
    },
    unmark({ bank }) {
      if (!listBanks().includes(bank)) throw new HttpError(400, '這一回還沒有題庫');
      clearMarks(cfg.notesDir, bank, m => m.by === 'quiz');
      return progressMap();
    },
    // 對話全文只留在記憶體，下課時寫進筆記資料夾
    transcript({ id, lines }) {
      const x = find(id);
      if (!Array.isArray(lines)) throw new HttpError(400, 'lines 要是陣列');
      // 太長時丟掉後面的，仍然回 200：前端送失敗會放回佇列一直重送
      for (const l of lines) {
        if (x.transcriptSize > TRANSCRIPT_MAX) break;
        x.transcriptSize += JSON.stringify(l).length;
        x.transcript.push(x.transcriptSize > TRANSCRIPT_MAX ? { who: 'section', text: '逐字稿太長，之後的對話沒有記下' } : l);
      }
      return {};
    },
    // 診斷用：只記事件和音量，不記說了什麼
    log({ line }) { console.log(`${new Date().toTimeString().slice(0, 8)} ${String(line).replace(/\s+/g, ' ').slice(0, 200)}`); return {}; },
    end({ id }) {
      const x = find(id);
      const wasEnded = !!x.lesson.ended;
      const result = endLesson(x);
      if (!wasEnded) x.lesson.ended.by_reader = true; // 家教要知道是使用者按了結束
      const snap = x.lesson.snapshot();
      if (x.remote && !wasEnded) broadcast(x, 'tool', 'end_session', result, snap);
      return { result, lesson: snap };
    },
  };

  const server = http.createServer(async (req, res) => {
    const json = (status, body) => { res.writeHead(status, { 'content-type': MIME['.json'], 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    res.setHeader('content-security-policy', "frame-ancestors 'self'"); // 其他網站不能把本機頁面放進 iframe
    try {
      if (!localHost(req.headers.host)) throw new HttpError(403, '只接受 localhost');
      if (!URL.canParse(req.url, 'http://localhost')) throw new HttpError(400, '網址格式不對');
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname.startsWith('/api/tutor/')) {
        const name = pathname.slice('/api/tutor/'.length);
        if (name === 'status' && req.method === 'GET') return json(200, { tutor: true, hasKey: !!cfg.key, model: cfg.model, mock: !!cfg.mock, remote: 7, course: COURSE.tag });
        if (name === 'progress' && req.method === 'GET') return json(200, progressMap());
        if (name === 'events' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
          res.flushHeaders?.();
          subscribers.add(res);
          res.on('close', () => subscribers.delete(res));
          if (activeRemote) {
            const { lesson, lastPoint } = activeRemote;
            const snap = lesson.snapshot();
            const base = { ...about(lesson), lesson: snap, replay: true };
            sendSse(res, { ...base, type: 'start', name: 'start', result: snap });
            if (lastPoint) sendSse(res, { ...base, type: 'tool', name: 'point_at', result: lastPoint });
            if (snap.pending) sendSse(res, { ...base, type: 'tool', name: 'show_question', result: snap.pending });
          } else sendSse(res, { type: 'idle' }); // 頁面靠這個知道服務重開過，原本的課已經不在
          return;
        }
        if (name === 'wait' && req.method === 'POST') {
          const { id, question_id, timeout_ms } = await readJson(req);
          const x = find(id);
          if (typeof question_id !== 'string' || !question_id) throw new HttpError(400, '缺少 question_id');
          const done = x.results.get(question_id) || x.lesson.findAnswer(question_id);
          if (done) {
            if (!res.writableEnded && !res.destroyed) {
              const body = formatWaitResult(x, question_id, done);
              if (!done.cancelled) x.delivered.add(question_id);
              json(200, body);
            }
            return;
          }
          const ms = timeout_ms == null ? 90000 : Math.min(Math.max(1, Number(timeout_ms) || 90000), 100000);
          const key = `${id}:${question_id}`;
          return await new Promise(resolve => {
            let settled = false;
            const cleanup = () => {
              clearTimeout(timer);
              const set = waiters.get(key);
              if (set) { set.delete(onAnswer); if (!set.size) waiters.delete(key); }
              res.off('close', onClose);
            };
            const onAnswer = raw => {
              if (settled) return;
              settled = true;
              cleanup();
              if (!res.writableEnded && !res.destroyed) {
                const body = formatWaitResult(x, question_id, raw);
                if (!raw.cancelled) x.delivered.add(question_id);
                json(200, body);
              }
              resolve();
            };
            const onClose = () => {
              if (settled) return;
              settled = true;
              cleanup();
              if (!res.writableEnded && !res.destroyed) json(200, { waiting: true });
              resolve();
            };
            const timer = setTimeout(onClose, ms);
            timer.unref?.();
            if (!waiters.has(key)) waiters.set(key, new Set());
            waiters.get(key).add(onAnswer);
            res.on('close', onClose);
          });
        }
        if (!Object.hasOwn(API, name)) throw new HttpError(404, '沒有這個功能');
        if (req.method !== 'POST') throw new HttpError(405, '只接受 POST');
        return json(200, await API[name](await readJson(req)));
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, '不支援');
      if (pathname === '/') return home(res);
      serveFile(req, res, pathname);
    } catch (e) {
      const status = e instanceof ToolError ? 409 : e instanceof URIError ? 400 : e.status || 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) json(status, { error: status === 500 && !e.expose ? '服務發生錯誤，請看終端機' : e.message }); else res.end();
    }
  });
  /** 服務要關掉了：正在上的課先存成筆記，不然整堂都會不見 */
  server.saveActive = () => {
    for (const x of lessons.values()) { // API key 版的舊分頁可能還在上，所以全部都看
      if (x.lesson.ended || !hasActivity(x)) continue;
      try { endLesson(x); } catch (e) { console.error(`筆記沒有存到：${e.message}`); }
    }
  };
  return server;
}

async function main(args) {
  let cfg = loadConfig();
  if (args.includes('--mock')) {
    const { startMock } = require('./mock/live');
    const mock = await startMock();
    cfg = { ...cfg, key: 'mock-key', mock: true, httpBase: mock.httpBase, wsBase: mock.wsBase };
  }
  const server = createServer(cfg);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { server.saveActive(); process.exit(0); });
  server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `連接埠 ${cfg.port} 已被使用。可以在 tutor/.env 改 TUTOR_PORT。` : e.message);
    process.exit(1);
  });
  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`本機服務已啟動（連接埠 ${cfg.port}）。`);
    if (!cfg.mock) console.log('Claude Code、Antigravity 上課：不需要 API key。執行 node tutor/claude.js start <章>-<回>，只打開它印出的網址。');
    console.log(`${cfg.mock ? '示範' : 'API key 版'}：http://localhost:${cfg.port}/`);
    console.log(cfg.mock ? '示範模式：假的模型，沒有聲音，不會連到 Google。' : cfg.key ? `API key 版的模型：${cfg.model}，已讀到金鑰。` : 'API key 版還沒有金鑰。要用這一版才需要填 tutor/.env。');
    console.log(`筆記會存在 ${cfg.notesDir}`);
  });
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { createServer };
