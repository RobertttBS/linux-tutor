#!/usr/bin/env node
// 給外部代理（例如 Claude Code 語音對話）操作本機家教頁面的 CLI。
'use strict';
const { loadConfig, COURSE } = require('./lib/config');
const { loadBank, lessonNo, listLessons, resolveLesson, nextLesson, lessonCode, lessonName } = require('./lib/bank');
const { loadPage, sectionText, pointTarget } = require('./lib/page');

const { readProgress, suggest, leftText, resumeFrom } = require('./lib/progress');

const { port, notesDir } = loadConfig();
const BASE = `http://127.0.0.1:${port}`;
const OLD_SERVER_MSG = '目前的本機服務是舊版（不支援新版遠端上課，需要 remote >= 7）。請重新啟動 node tutor/server.js';
const USAGE = '用法：node tutor/claude.js <progress | list [章] | start [<章>-<回> [節]] [--new] | point <區塊>[:行號、動畫步數或圖上的字]… | ask probe|confirm [--skip-probe] [--wait] | wait | answer <A-D> <選項內容片段> | answer unsure | next [--skip] | goto <節> | end [--summary 文字] [--takeaway 文字]… | defer <話題> <理由> [--user] | status>';
const POINT_USAGE = `用法：node tutor/claude.js point <區塊>[:<位置>] …（1 到 3 處）
  程式碼：3:65 或 3:65-70（行號）
  動畫：4:3（停在第 3 步）、4:2-4（從第 2 步自動走到第 4 步）、4:+（下一步）、4:-（上一步）
  其他圖：5:ring_tail（標出圖上有這個字的部分）`;
const STATUS_LABEL = { open: '未完成', passed: '學過', review: '待複習', skipped: '跳過' };
const CIRCLED = ['①', '②', '③'];
const TYPE_LABEL = { p: '段落', code: '程式碼', fig: '圖表', aside: '補充', conclude: '結果' };
const WAIT_LIMIT_MS = 15 * 60 * 1000;
// 代理記得的 skill 可能是舊版，所以關鍵步驟由指令當場提醒
const ASK_NEXT = '（給家教，不要唸）下一步：在背景執行 node tutor/claude.js wait（Claude Code 用 run_in_background，Antigravity 用 WaitMsBeforeAsync 500），然後立刻結束這一輪，把題目唸給使用者。在前景等會讓使用者聽不到任何話。';
// 語音前台會自己接話，不一定轉給家教；使用者點選畫面上的題目才一定叫得醒。所以每一輪都要留一題在畫面上
const CONFIRM_NEXT = '先在背景執行 node tutor/claude.js ask confirm --wait，再開口。同一輪講完重點，最後唸 next_question 的題目。不要另外問問題，也不要停下來問「清楚嗎」。';
const SECTION_NEXT = '執行 node tutor/claude.js next，再在背景執行 node tutor/claude.js ask probe --wait，然後開口：先回應這一題，再帶到新的一節和它的探底題。不要另外問問題。';
const LAST_NEXT = '這是最後一節。執行 node tutor/claude.js end 存筆記，再回應這一題並收尾。';
const ALL_NEXT = '這一回的每一節都學過了，不用再往下。執行 node tutor/claude.js end 存筆記，再回應這一題並收尾。使用者說還想看別節時，才用 start 開那一節。';
const UPCOMING_NOTE = '（給家教）這一節的下一題。出題時才唸；在那之前不要說出題目，也不要暗示答案。';
const KNOWN_CMDS = new Set(['progress', 'list', 'start', 'point', 'ask', 'wait', 'answer', 'next', 'goto', 'end', 'defer', 'status']);

/** 服務的錯誤訊息用的是工具名稱，這裡換成指令 */
const asCli = s => String(s).replace(/用 kind=(probe|confirm) 出\S*?題/, '執行 node tutor/claude.js ask $1').replace('用 skip=true', '用 next --skip').replace(/呼叫 (\w+)/g, (m, t) => (CMD_OF[t] ? `執行 node tutor/claude.js ${CMD_OF[t]}` : m));
const CMD_OF = { next_section: 'next', end_session: 'end', show_question: 'ask', defer_topic: 'defer' };

function die(msg) {
  console.error(asCli(msg));
  process.exit(1);
}

const isFlag = a => typeof a === 'string' && (a.startsWith('--') || /^-[a-zA-Z]/.test(a));
/** 作答片段和話題可能是 -EINVAL 這種內容，只有 -- 開頭的才當旗標 */
const isLongFlag = a => a.startsWith('--');

async function checkServer() {
  let res;
  try {
    res = await fetch(`${BASE}/api/tutor/status`);
  } catch {
    die('本機服務沒有在跑。請先執行 node tutor/server.js');
  }
  const j = await res.json().catch(() => ({}));
  if (j.tutor && j.course !== COURSE.tag) die(`連接埠 ${port} 上跑的不是「${COURSE.name}」的服務（可能是另一套教材）。請在 tutor/.env 改 TUTOR_PORT，再執行 node tutor/server.js`);
  if (!res.ok || !(j.remote >= 7)) die(OLD_SERVER_MSG);
}

async function post(name, body) {
  let res;
  try {
    res = await fetch(`${BASE}/api/tutor/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    die(name === 'wait'
      ? '本機服務已關閉或連線中斷。請確認 node tutor/server.js 還在跑'
      : '本機服務沒有在跑。請先執行 node tutor/server.js');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (name === 'wait' && res.status === 404 && j.error === '沒有這個功能') die(OLD_SERVER_MSG);
    die(j.error || `本機服務回應 ${res.status}`);
  }
  return j;
}

async function readReplay() {
  let res;
  try {
    res = await fetch(`${BASE}/api/tutor/events`);
  } catch {
    die('本機服務沒有在跑。請先執行 node tutor/server.js');
  }
  if (res.status === 404) die(OLD_SERVER_MSG);
  if (!res.ok) die(`讀取課堂狀態失敗（${res.status}）`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const timer = setTimeout(() => reader.cancel().catch(() => {}), 2000);
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const m = buf.match(/^data: (.*)\n/m); // 等整行到齊，內容可能分段送達
      if (m) { const ev = JSON.parse(m[1]); return ev.type === 'idle' ? null : { ...ev.lesson, bank: ev.bank }; }
      if (buf.includes('\n\n') && !buf.includes('data:')) return null;
    }
    // 不能當成沒有課堂，否則 start 會把進行中的課重開
    die('讀不到目前的課堂狀態。請再執行一次；還是不行就重新啟動 node tutor/server.js');
  } finally {
    clearTimeout(timer);
    await reader.cancel().catch(() => {});
  }
}

async function requireLesson() {
  const lesson = await readReplay();
  if (!lesson || lesson.ended) die('目前沒有進行中的課堂。請先執行 node tutor/claude.js start <章>-<回>（用 list 查有哪些回）');
  return lesson;
}

const nameOf = id => { const l = listLessons().find(x => x.id === id); return l ? lessonName(l) : id; };

function printLessons(chapter, write = console.log) {
  const lessons = listLessons().filter(l => chapter == null || l.ch === chapter);
  if (!lessons.length) write(chapter == null ? '還沒有任何題庫' : `第 ${chapter} 章還沒有題庫`);
  let ch = null;
  for (const l of lessons) {
    if (l.ch !== ch) write(l.chapter);
    ch = l.ch;
    write(`  ${lessonCode(l)}  ${l.title}`);
  }
}

function printNext(bankId) {
  const next = nextLesson(bankId);
  console.log(next ? `下一回：${lessonName(next)}。要接著上就執行 node tutor/claude.js start ${lessonCode(next)}` : '這是最後一回。');
}

function printSection(bankId, n) {
  const bank = loadBank(bankId);
  const page = loadPage(bank.page);
  const sec = page.sections[n - 1];
  if (!sec) die(`找不到第 ${n} 節的教材`);
  console.log(sectionText(sec));
}

function firstPointableBlock(bankId, n) {
  const bank = loadBank(bankId);
  const page = loadPage(bank.page);
  const sec = page.sections[n - 1];
  if (!sec) return null;
  for (let k = 1; k <= sec.blocks.length; k++) {
    if (pointTarget(sec, k)) return k;
  }
  return null;
}

async function autoPoint(id, bankId, n) {
  const k = firstPointableBlock(bankId, n);
  if (k != null) await post('tool', { id, name: 'point_at', args: { block: k } });
}

function parseIntArg(raw, name) {
  if (!/^-?\d+$/.test(String(raw))) die(`${name} 必須是整數`);
  return Number(raw);
}

function fmtTime(iso) {
  if (!iso) return '??:??';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '??:??';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 以前的紀錄。進度檔壞掉時當成沒有，上課照常 */
function progressOf(bank) { try { return readProgress({ dir: notesDir }).find(p => p.lesson.id === bank); } catch { return undefined; } }
/** 這堂課的狀態，加上以前學過的節 */
function fmtRecords(records = [], bank) {
  const before = progressOf(bank)?.sections;
  return records.map(r => {
    const old = ['open', 'skipped'].includes(r.status) && ['passed', 'review'].includes(before?.get(r.n)) ? before.get(r.n) : null;
    return `${r.n}:${old ? `${STATUS_LABEL[old]}（以前）` : STATUS_LABEL[r.status] || r.status}`;
  }).join('  ');
}

function printQuestion(q, write = console.log) {
  write(`[${q.kind}] ${q.question_id}`);
  write(q.question);
  for (const o of q.options || []) write(`${o.key}. ${o.text}`);
}

const normMatch = s => String(s ?? '').replace(/`/g, '').replace(/\s+/g, '').toLowerCase();

function linesLabel(t) {
  if (t?.step) return `第 ${t.step}${t.until ? `–${t.until}` : ''} 步`;
  if (t?.parts) return `「${t.parts.map(p => p.label.slice(0, 20)).join('」「')}」`;
  if (!t?.lines) return '';
  return t.lines[0] === t.lines[1] ? `第 ${t.lines[0]} 行` : `第 ${t.lines[0]}–${t.lines[1]} 行`;
}

const pointName = ({ block, from, to, step }) => `〔${block}〕${step ? `動畫第 ${step} 步` : linesLabel({ lines: from == null ? null : [from, to] })}`;
const readerText = view => view.map(v => `讀者自己把〔${v.block}〕的動畫停在第 ${v.step} 步`).join('；');

/** 這一節有動畫，但自動標的地方不是動畫：說明可以改標動畫 */
function animHint(bankId, n, pointed) {
  const blocks = loadPage(loadBank(bankId).page).sections[n - 1].blocks;
  if (!pointed || pointed.some(p => p.step)) return '';
  const k = blocks.findIndex(b => b.type === 'fig' && b.fig.type === 'anim') + 1;
  return k ? `想用動畫講時，開口前可以改跑一次 node tutor/claude.js point ${k}:<步>。` : '';
}
/** 這一回是不是每一節都學過了（以前的也算） */
async function allPassed(bank) {
  const j = await fetch(`${BASE}/api/tutor/progress`).then(r => r.json()).catch(() => ({}));
  return loadBank(bank).sections.every(s => j.progress?.[bank]?.[s.n] === 'passed');
}
/** 作答結果加上「現在該做什麼」 */
async function printAnswer(result, { bank, section }) {
  const last = section.n === loadBank(bank).sections.length;
  const { pointed, reader_view, ...rest } = result;
  const all = !last && !rest.next_question && await allPassed(bank);
  if (all && rest.directive) rest.directive = rest.directive.replace('接著呼叫 next_section。', '');
  const marks = pointed?.map((p, i) => (pointed.length > 1 ? CIRCLED[i] : '') + pointName(p) + (p.held ? `（畫面沒有跳，讀者停在第 ${p.held} 步；可以請他按「跳到家教講的第 ${p.step} 步」）` : ''));
  const todo = rest.next_question ? CONFIRM_NEXT : last ? LAST_NEXT : all ? ALL_NEXT : SECTION_NEXT;
  const next_step = `使用者正在等你開口。${marks ? `頁面已經標好 ${marks.join('、')}，不用再跑 point。${animHint(bank, section.n, pointed)}` : rest.next_question ? '開口前最多先跑一次 point。' : ''}${todo}`;
  console.log(JSON.stringify({ ...rest, ...(marks && { pointed: marks }), ...(reader_view && { reader_view: `${readerText(reader_view)}。先從他看的那一步講起。` }), ...(rest.next_question && { next_question_note: UPCOMING_NOTE }), next_step }, null, 2));
}

async function waitAnswer(lesson, question_id) {
  const { id } = lesson;
  const deadline = Date.now() + WAIT_LIMIT_MS;
  for (;;) {
    const remain = deadline - Date.now();
    if (remain <= 0) return console.log(JSON.stringify({ waiting: true }, null, 2));
    const result = await post('wait', { id, question_id, timeout_ms: Math.min(90000, Math.max(1, remain)) });
    if (result.waiting) continue;
    if (result.cancelled) {
      const now = await readReplay();
      if (now?.id === id && now.ended?.by_reader) result.next_step = `使用者在頁面按了「結束並存筆記」，筆記已存：${now.ended.file}。用一句話收尾，再問要不要接著上。`;
    }
    if (result.cancelled || result.already_delivered) return console.log(JSON.stringify(result, null, 2));
    return printAnswer(result, lesson);
  }
}

/** 先印出這一節的下一題，出題時就能用 ask --wait 一次完成。已經確認完的節沒有下一題，改說接下來要做什麼 */
function printUpcoming(lesson, bankId) {
  if (!lesson) return;
  if (!lesson.upcoming) {
    if (!lesson.pending) console.log(`---\n（給家教，不要唸）這一節已經確認完。${lesson.section.n === loadBank(bankId).sections.length ? '執行 node tutor/claude.js end 存筆記。' : '執行 node tutor/claude.js next 到下一節。'}`);
    return;
  }
  console.log(`---\n${UPCOMING_NOTE}`);
  printQuestion(lesson.upcoming);
}

/** 開場用：上次上到哪裡，接下來可以上什麼。服務沒開也能用 */
async function printProgress() {
  const up = await fetch(`${BASE}/api/tutor/status`).then(r => r.ok, () => false);
  if (up) await checkServer();
  const replay = up ? await readReplay() : null;
  const active = replay && !replay.ended ? { bank: replay.bank, section: replay.section.n } : null;
  const progress = readProgress({ dir: notesDir });
  if (active) console.log(`正在上：${nameOf(replay.bank)}，目前第 ${replay.section.n} 節。各節狀態：${fmtRecords(replay.records, replay.bank)}`);
  if (!progress.length) { if (!active) console.log('還沒有學習紀錄，這是第一次上課，或之前沒有下課存筆記。'); }
  else {
    console.log(`有紀錄的有 ${progress.length} 回，其中 ${progress.filter(p => !p.left.length).length} 回全部完成。最近的在前：`);
    for (const p of progress.slice(0, 5)) console.log(`  ${p.at.slice(0, 10)}  ${lessonName(p.lesson)}：${p.left.length ? leftText(p.left) : '全部完成'}`);
  }
  const options = suggest(progress, active);
  if (!options.length) return console.log('每一回都完成了。問使用者想複習哪一回。');
  console.log('建議：');
  options.forEach((o, i) => console.log(`  ${i + 1}. ${o.text} → node tutor/claude.js start ${o.args}`));
  console.log('（給家教，不要唸）用一句話說上次的進度，再問使用者要選哪一個。等他回答才執行 start。');
}

async function main([cmd, ...args]) {
  if (!KNOWN_CMDS.has(cmd)) die(USAGE);
  if (cmd === 'list') {
    for (const a of args) if (isFlag(a)) die(`未知旗標：${a}`);
    if (args.length > 1) die('用法：node tutor/claude.js list [章]');
    if (!args.length) return printLessons();
    const { chapter, error } = resolveLesson(args[0]);
    if (chapter == null) die(error || '用法：node tutor/claude.js list [章]，例如 list 2');
    return printLessons(chapter);
  }
  if (cmd === 'progress') {
    if (args.length) die('用法：node tutor/claude.js progress');
    return printProgress();
  }
  await checkServer();

  switch (cmd) {
    case 'start': {
      let isNew = false;
      let target = null;
      let section = null;
      for (const a of args) {
        if (a === '--new') isNew = true;
        else if (isFlag(a)) die(`未知旗標：${a}`);
        else if (target == null) target = a;
        else if (section == null) section = parseIntArg(a, 'section');
        else die(`多餘的參數：${a}`);
      }
      const want = target == null ? {} : resolveLesson(target);
      if (want.error) die(`${want.error}。查有哪些回：node tutor/claude.js list`);
      if (want.chapter != null) {
        // 可能是章也可能是節，不猜
        const first = listLessons().find(l => l.ch === want.chapter);
        console.error(`請寫成 章-回，例如 start ${first ? lessonCode(first) : `${want.chapter}-1`}`);
        printLessons(want.chapter, console.error);
        process.exit(1);
      }
      const replay = await readReplay();
      const existing = replay && !replay.ended ? replay : null;
      const bankId = want.id || existing?.bank;
      if (!bankId) {
        console.log('還沒有開課：請指定要上哪一回，例如 start 2-1');
        printLessons();
        break;
      }
      const bank = loadBank(bankId);
      if (!isNew && existing?.bank === bankId) {
        console.log(`接續 ${fmtTime(existing.started_at)} 開始的課堂（ID：${existing.id}）`);
        console.log(`這堂課：${nameOf(bankId)}`);
        console.log(`頁面：http://localhost:${port}/${bank.page}?tutor=claude`);
        console.log(`各節狀態：${fmtRecords(existing.records, bankId)}`);
        if (section != null) {
          const { result, lesson } = await post('tool', { id: existing.id, name: 'goto_section', args: { section } });
          if (result?.error) die(result.error);
          if (result.moved) await autoPoint(existing.id, bankId, result.section.n);
          else if (lesson?.pending) {
            console.log('等待中的題目：');
            printQuestion(lesson.pending);
          }
          console.log('---');
          printSection(bankId, result.section.n);
          printUpcoming(lesson, bankId);
        } else {
          console.log(`目前：第 ${existing.section.n} 節「${existing.section.title}」`);
          if (existing.pending) {
            console.log('等待中的題目：');
            printQuestion(existing.pending);
          }
          console.log('---');
          printSection(bankId, existing.section.n);
          printUpcoming(existing, bankId);
        }
        break;
      }
      const snap = await post('start', { bank: bankId, section: section == null ? 1 : section, remote: true });
      // 舊筆記的檔名最重要，先印，後面出錯也看得到
      if (snap.previous) console.log(`上一堂課（${nameOf(snap.previous.bank)}）還沒下課，已先存成筆記：${snap.previous.file}`);
      await autoPoint(snap.id, bankId, snap.section.n);
      console.log(`開始：${nameOf(bankId)}`);
      console.log(`頁面：http://localhost:${port}/${bank.page}?tutor=claude`);
      console.log(`課堂 ID：${snap.id}`);
      if (section == null) {
        const p = progressOf(bankId);
        if (p?.left.length && resumeFrom(p) !== 1) console.log(`（給家教，不要唸）以前上過這一回：${leftText(p.left)}。使用者要接著上，就先執行 node tutor/claude.js goto ${resumeFrom(p)}；要從頭來才用下面第 1 節。`);
      }
      console.log('---');
      printSection(bankId, snap.section.n);
      printUpcoming(snap, bankId);
      break;
    }
    case 'point': {
      for (const a of args) if (isFlag(a)) die(`未知旗標：${a}`);
      if (args.length < 1 || args.length > 3) die(POINT_USAGE);
      const points = args.map(raw => {
        const m = String(raw).match(/^(\d+)(?::(.+))?$/s);
        if (!m) die(`格式不正確：${raw}\n${POINT_USAGE}`);
        const p = { block: Number(m[1]) }, at = m[2];
        if (at == null) return p;
        const nums = at.match(/^(\d+)(?:-(\d+))?$/);
        if (nums) { p.from = Number(nums[1]); if (nums[2] != null) p.to = Number(nums[2]); }
        else if (at === '+' || at === '-') p.move = at === '+' ? 'next' : 'prev';
        else p.part = at;
        return p;
      });
      const lesson = await requireLesson();
      const { result } = await post('tool', { id: lesson.id, name: 'point_at', args: { points } });
      if (result?.error) die(`${result.error}\n${POINT_USAGE}`);
      const targets = result.targets || (result.target ? [result.target] : []);
      if (targets.length === 1 && targets[0].held) { /* 畫面沒有動，只印下面的說明 */ }
      else if (targets.length === 1) {
        const lines = linesLabel(targets[0]);
        console.log(`已標示〔${points[0].block}〕${lines ? `（${lines}）` : ''}`);
      } else {
        const parts = targets.map((t, i) => {
          const lines = linesLabel(t);
          const lbl = TYPE_LABEL[t?.type] || '區塊';
          return `${CIRCLED[i] || `#${i + 1}`} 〔${points[i].block}〕${lbl}${lines ? `（${lines}）` : ''}${t.held ? '（畫面沒有跳）' : ''}`;
        });
        console.log(`已標示：${parts.join('、')}`);
      }
      for (const [i, t] of targets.entries()) {
        if (t.held) console.log(`讀者正在自己操作〔${points[i].block}〕的動畫（停在第 ${t.held} 步），畫面沒有跳。先講他看的那一步，或請他按「跳到家教講的第 ${t.step} 步」。`);
        else if (t.until) console.log(`動畫會依講解的速度，從第 ${t.step} 步自動走到第 ${t.until} 步。開口時照順序說「第 ${t.step} 步」「第 ${t.step + 1} 步」。`);
      }
      break;
    }
    case 'ask': {
      let kind = null;
      let skipProbe = false;
      let wait = false;
      for (const a of args) {
        if (a === '--skip-probe') skipProbe = true;
        else if (a === '--wait') wait = true;
        else if (isFlag(a)) die(`未知旗標：${a}`);
        else if (kind == null) kind = a;
        else die(`多餘的參數：${a}`);
      }
      if (kind !== 'probe' && kind !== 'confirm') die('用法：node tutor/claude.js ask probe|confirm [--skip-probe] [--wait]');
      if (skipProbe && kind !== 'confirm') die('--skip-probe 只能用在 ask confirm');
      const lesson = await requireLesson();
      const toolArgs = skipProbe ? { kind, skip_probe: true } : { kind };
      const { result } = await post('tool', { id: lesson.id, name: 'show_question', args: toolArgs });
      if (result?.error) die(result.error);
      if (wait) { await waitAnswer(lesson, result.question_id); break; }
      printQuestion(result);
      console.log(ASK_NEXT);
      break;
    }
    case 'wait': {
      for (const a of args) if (isFlag(a)) die(`未知旗標：${a}`);
      if (args.length > 0) die('用法：node tutor/claude.js wait');
      const lesson = await requireLesson();
      const qid = lesson.pending?.question_id || lesson.last_question;
      if (!qid) die('還沒有出題。請先執行 ask probe 或 ask confirm');
      await waitAnswer(lesson, qid);
      break;
    }
    case 'answer': {
      if (args.length === 0) die('用法：node tutor/claude.js answer <A-D> <選項內容片段> | unsure');
      if (isFlag(args[0])) die(`未知旗標：${args[0]}`);
      const raw = String(args[0]).trim();
      const isUnsure = raw.toLowerCase() === 'unsure';
      const choice = isUnsure ? 'unsure' : raw.toUpperCase();
      if (!isUnsure && !['A', 'B', 'C', 'D'].includes(choice)) {
        die('用法：node tutor/claude.js answer <A-D> <選項內容片段> | unsure');
      }
      if (isUnsure && args.length > 1) {
        const bad = args.slice(1).find(isFlag);
        die(bad ? `未知旗標：${bad}` : 'answer unsure 不需要額外參數');
      }
      if (!isUnsure) {
        const bad = args.slice(1).find(isLongFlag);
        if (bad) die(`未知旗標：${bad}`);
      }
      const lesson = await requireLesson();
      if (!lesson.pending) die('目前沒有等待回答的題目。請先執行 ask probe 或 ask confirm');
      if (!isUnsure) {
        const frag = normMatch(args.slice(1).join(' '));
        const opt = (lesson.pending.options || []).find(o => o.key === choice);
        if ([...frag].length < 2 || !opt || !normMatch(opt.text).includes(frag)) {
          console.error(`選項 ${choice} 的內容片段對不上（去掉反引號和空白後至少 2 個字，並符合目前這一題的選項 ${choice}），已取消送出。`);
          printQuestion(lesson.pending, console.error);
          process.exit(1);
        }
      }
      const { result } = await post('tool', { id: lesson.id, name: 'submit_answer', args: { question_id: lesson.pending.question_id, choice } });
      if (result?.error) die(result.error);
      await printAnswer(result, lesson);
      break;
    }
    case 'next': {
      let skip = false;
      for (const a of args) {
        if (a === '--skip') skip = true;
        else if (isFlag(a)) die(`未知旗標：${a}`);
        else die(`多餘的參數：${a}`);
      }
      const lesson = await requireLesson();
      const { result, lesson: now } = await post('tool', { id: lesson.id, name: 'next_section', args: skip ? { skip: true } : {} });
      if (result?.error) die(result.error);
      if (result.finished) { console.log('這是最後一節。'); printNext(lesson.bank); break; }
      await autoPoint(lesson.id, lesson.bank, result.section.n);
      printSection(lesson.bank, result.section.n);
      printUpcoming(now, lesson.bank);
      break;
    }
    case 'goto': {
      for (const a of args) if (isFlag(a)) die(`未知旗標：${a}`);
      if (args.length !== 1) die('用法：node tutor/claude.js goto <節>');
      const section = parseIntArg(args[0], 'section');
      const lesson = await requireLesson();
      const { result, lesson: now } = await post('tool', { id: lesson.id, name: 'goto_section', args: { section } });
      if (result?.error) die(result.error);
      if (result.moved) await autoPoint(lesson.id, lesson.bank, result.section.n);
      printSection(lesson.bank, result.section.n);
      printUpcoming(now, lesson.bank);
      break;
    }
    case 'end': {
      let summary;
      const takeaways = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--summary') {
          if (i + 1 >= args.length) die('--summary 後面需要文字');
          summary = args[++i];
        } else if (a === '--takeaway') {
          if (i + 1 >= args.length) die('--takeaway 後面需要文字');
          takeaways.push(args[++i]);
        } else if (isFlag(a)) {
          die(`未知旗標：${a}`);
        } else {
          die(`多餘的參數：${a}`);
        }
      }
      const lesson = await requireLesson();
      const toolArgs = {};
      if (summary !== undefined) toolArgs.summary = summary;
      if (takeaways.length) toolArgs.takeaways = takeaways;
      const { result } = await post('tool', { id: lesson.id, name: 'end_session', args: toolArgs });
      if (result?.error) die(result.error);
      console.log(`筆記已存：${result.file}${result.wip && result.review_only ? '（還有待複習的節）' : result.wip ? '（還沒走完，標成 wip）' : ''}`);
      if (result.resume) console.log(`${result.review_only ? '每一節都上過了，要複習就' : '這一回還沒走完，要接著上就'}執行 node tutor/claude.js start ${lessonCode(lessonNo(lesson.bank))} ${result.resume}`);
      printNext(lesson.bank);
      break;
    }
    case 'defer': {
      let isUser = false;
      const pos = [];
      for (const a of args) {
        if (a === '--user') isUser = true;
        else if (isLongFlag(a)) die(`未知旗標：${a}`);
        else pos.push(a);
      }
      if (pos.length !== 2) die('用法：node tutor/claude.js defer <話題> <理由> [--user]');
      const lesson = await requireLesson();
      const toolArgs = { topic: pos[0], reason: pos[1] };
      if (isUser) toolArgs.source = 'user_deferred';
      const { result } = await post('tool', { id: lesson.id, name: 'defer_topic', args: toolArgs });
      if (result?.error) die(result.error);
      console.log(`已記下待回頭看：${pos[0]}`);
      break;
    }
    case 'status': {
      for (const a of args) if (isFlag(a)) die(`未知旗標：${a}`);
      if (args.length > 0) die('用法：node tutor/claude.js status');
      const lesson = await requireLesson();
      console.log(`課堂 ID：${lesson.id}`);
      console.log(`這堂課：${nameOf(lesson.bank)}`);
      console.log(`目前：第 ${lesson.section.n} 節「${lesson.section.title}」`);
      console.log(`各節狀態：${fmtRecords(lesson.records, lesson.bank)}`);
      if (lesson.pending) {
        console.log('等待中的題目：');
        printQuestion(lesson.pending);
      } else {
        console.log('等待中的題目：無');
      }
      const { reader_view } = await post('view', { id: lesson.id });
      if (reader_view) console.log(readerText(reader_view));
      break;
    }
  }
}

main(process.argv.slice(2)).catch(e => die(e.message));
