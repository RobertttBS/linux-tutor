// 題庫：載入、列出、檢查
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { REPO, loadPage, sectionText, norm } = require('./page');

const LEVELS = new Set(['solid', 'partial', 'misconception', 'unsure']);

function listBanks(repo = REPO) {
  const root = path.join(repo, 'tutor', 'bank');
  const ids = [];
  if (!fs.existsSync(root)) return ids;
  for (const dir of fs.readdirSync(root).sort()) {
    const d = path.join(root, dir);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).sort()) if (f.endsWith('.json')) ids.push(`${dir}/${f.slice(0, -5)}`);
  }
  return ids;
}

function loadBank(id, repo = REPO) {
  // 只看這一個檔。這裡掃整個資料夾的話，listLessons 會變成 回數 × 整個題庫
  const file = path.join(repo, 'tutor', 'bank', `${id}.json`);
  if (!/^[^./\\\0][^/\\\0]*\/[^./\\\0][^/\\\0]*$/.test(id) || !fs.existsSync(file)) throw new Error(`沒有這份題庫：${id}`);
  const bank = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { id, ...bank };
}

/** 題庫 id（NN-章/NN-回）→ { ch, no }；不是這個格式就回傳 null */
function lessonNo(id) {
  const m = String(id ?? '').match(/^(\d+)-[^/]*\/(\d+)-/);
  return m && { ch: Number(m[1]), no: Number(m[2]) };
}

/** 有題庫的回，依章、回順序 */
function listLessons(repo = REPO) {
  const titles = new Map();
  const chapterTitle = dir => {
    if (!titles.has(dir)) titles.set(dir, JSON.parse(fs.readFileSync(path.join(repo, 'codestory', dir, 'series.json'), 'utf8')).title);
    return titles.get(dir);
  };
  return listBanks(repo).filter(lessonNo).map(id => {
    const { title, page } = loadBank(id, repo);
    return { id, ...lessonNo(id), title, chapter: chapterTitle(id.split('/')[0]), page };
  }).sort((a, b) => a.ch - b.ch || a.no - b.no);
}

/** codestory 裡所有的回，不管有沒有題庫 */
function pageIds(repo = REPO) {
  const root = path.join(repo, 'codestory');
  return fs.readdirSync(root).filter(d => /^\d+-/.test(d)).sort().flatMap(d =>
    fs.readdirSync(path.join(root, d)).filter(f => /^\d+-.*\.html$/.test(f)).sort().map(f => `${d}/${f.slice(0, -5)}`));
}

/** 把 2-1、ch2-1、第2章第1回、NN-章名/1 這類寫法轉成 { id }；只給章是 { chapter }；對不上是 { error } */
function resolveLesson(text, repo = REPO) {
  const t = String(text ?? '').normalize('NFKC').trim().toLowerCase();
  const byNo = t.match(/^(?:ch)?(\d+)(?:[-/.](\d+))?$/) || t.match(/^第\s*(\d+)\s*章(?:\s*第\s*(\d+)\s*回)?$/);
  const bySlug = !byNo && t.match(/^((\d+)-[a-z][^/]*)(?:\/((\d+)(?:-[^/]+)?))?$/);
  if (!byNo && !bySlug) return { error: `看不懂「${text}」，請寫成 章-回，例如 2-1` };
  const ch = Number(byNo ? byNo[1] : bySlug[2]);
  const rawNo = byNo ? byNo[2] : bySlug[4];
  const inChapter = pageIds(repo).filter(id => lessonNo(id).ch === ch);
  // 寫了名稱就要完全對上，不能只看數字
  if (!inChapter.length || (bySlug && !inChapter[0].startsWith(`${bySlug[1]}/`))) return { error: bySlug ? `沒有「${bySlug[1]}」這一章` : `沒有第 ${ch} 章` };
  if (rawNo == null) return { chapter: ch };
  const no = Number(rawNo);
  const id = inChapter.find(x => lessonNo(x).no === no);
  if (!id) return { error: `沒有第 ${ch} 章第 ${no} 回` };
  if (bySlug && bySlug[3] !== bySlug[4] && id !== t) return { error: `沒有「${t}」這一回` };
  return listBanks(repo).includes(id) ? { id } : { error: `第 ${ch} 章第 ${no} 回還沒有題庫` };
}

/** 下一個有題庫的回，可以跨章；最後一回是 null */
function nextLesson(id, repo = REPO) {
  const all = listLessons(repo), i = all.findIndex(l => l.id === id);
  return (i >= 0 && all[i + 1]) || null;
}

const lessonCode = l => `${l.ch}-${l.no}`;
const lessonName = l => `第 ${l.ch} 章第 ${l.no} 回「${l.title}」（${lessonCode(l)}）`;

// 回傳錯誤訊息陣列；空陣列代表通過
function checkBank(bank, page) {
  const err = [];
  const bad = (where, msg) => err.push(`${bank.id} ${where}：${msg}`);
  if (bank.title !== page.title) bad('title', `題庫寫「${bank.title}」，頁面是「${page.title}」`);
  if (bank.sections.length !== page.sections.length) bad('sections', `題庫有 ${bank.sections.length} 節，頁面有 ${page.sections.length} 節`);
  const ids = new Set();
  const positions = [];
  bank.sections.forEach((s, i) => {
    const ps = page.sections[i];
    const at = `第 ${i + 1} 節`;
    if (!ps) return;
    if (s.n !== i + 1) bad(at, `n 應該是 ${i + 1}`);
    if (s.title !== ps.title) bad(at, `標題對不上，頁面是「${ps.title}」`);
    if (!s.reteach) bad(at, '缺 reteach');
    if (!s.deeper || !s.deeper.q || !s.deeper.a) bad(at, '缺 deeper 的 q 或 a');
    const text = norm(sectionText(ps));
    if (!s.probe) bad(at, '缺探底題');
    if (!Array.isArray(s.confirm) || s.confirm.length !== 2) bad(at, '確認題要剛好 2 題');
    const questions = [s.probe && ['探底', s.probe], ...(s.confirm || []).map((q, k) => [`確認 ${k + 1}`, q])].filter(Boolean);
    for (const [kind, q] of questions) {
      const w = `${at} ${kind}`;
      if (!q.id || ids.has(q.id)) bad(w, 'id 空白或重複');
      ids.add(q.id);
      if (!q.q) bad(w, '缺題目');
      if (!Array.isArray(q.options) || q.options.length < 3 || q.options.length > 4) { bad(w, '選項要 3 到 4 個'); continue; }
      if (new Set(q.options.map(o => o.text)).size !== q.options.length) bad(w, '選項重複');
      if (!Array.isArray(q.evidence) || !q.evidence.length) bad(w, '缺 evidence');
      for (const e of q.evidence || []) if (!text.includes(norm(e))) bad(w, `頁面這一節找不到依據「${e}」`);
      if (kind === '探底') {
        for (const o of q.options) if (!LEVELS.has(o.level) || !o.reply) bad(w, `選項「${o.text}」缺 level 或 reply`);
        if (!q.options.some(o => o.level === 'solid')) bad(w, '至少要有一個 solid 選項');
      } else {
        const right = q.options.filter(o => o.correct === true);
        if (right.length !== 1) bad(w, `正確答案要剛好 1 個，現在有 ${right.length} 個`);
        for (const o of q.options) {
          if (!o.why) bad(w, `選項「${o.text}」缺 why`);
          if (!o.correct && !o.misconception) bad(w, `錯誤選項「${o.text}」缺 misconception`);
        }
        positions.push(q.options.findIndex(o => o.correct));
      }
    }
  });
  if (positions.length > 2 && new Set(positions).size === 1) bad('選項順序', '每一題的正確答案都在同一個位置');
  return err;
}

const pageOf = id => `codestory/${id}.html`;

/** 檔案壞掉或頁面不見也回傳錯誤訊息，不丟例外，才能接著檢查下一回 */
function checkById(id, repo = REPO) {
  try {
    const b = loadBank(id, repo);
    if (b.page !== pageOf(id)) return [`${id} page：應該是「${pageOf(id)}」，現在是「${b.page}」`];
    return checkBank(b, loadPage(b.page, repo));
  } catch (e) { return [`${id}：讀不出來，${e.message}`]; }
}

// ---- 出題守則裡能機械檢查的部分（tutor/SPEC.md §5） ----
const KEYS = ['A', 'B', 'C', 'D'];
const plain = s => String(s ?? '').replace(/`/g, '');
const len = s => [...plain(s).trim()].length;
const THING = '執行緒|行程|程序|執行者|物件|節點|核心|thread|task|process|CPU|cgroup|socket';
// 前後不能黏著其他英數字，也放過「D 狀態」「C 語言」「B+ tree」「D-cache」這些本來就有的名稱
const LETTER = '(?<![A-Za-z0-9_])[A-D](?![A-Za-z0-9_+-]|\\s*(?:狀態|語言|state))';
const NAMED = new RegExp(`(?:${THING})\\s*${LETTER}|${LETTER}\\s*(?:執行緒|行程|thread|task|process)`);
const PAIR = new RegExp(`${LETTER}\\s*[和跟與、]\\s*${LETTER}`);

/** 回傳違反守則的訊息陣列。題庫要先通過 checkBank */
function lintBank(bank) {
  const err = [];
  const bad = (where, msg) => err.push(`${bank.id} ${where}：${msg}`);
  const letters = (where, s, re) => { const m = plain(s).match(re); if (m) bad(where, `「${m[0]}」會和選項字母撞名，改用甲、乙、丙、丁或有意義的名稱`); };
  const right = [], longest = [];
  for (const s of bank.sections) {
    const at = `第 ${s.n} 節`;
    for (const [kind, q] of [['探底', s.probe], ['確認 1', s.confirm[0]], ['確認 2', s.confirm[1]]]) {
      const w = `${at} ${kind}（${q.id}）`;
      if (len(q.q) > 110) bad(w, `題幹 ${len(q.q)} 字，要縮到 110 字以內`);
      letters(`${w} 題幹`, q.q, NAMED); letters(`${w} 題幹`, q.q, PAIR);
      if (q.options.length !== 4) bad(w, `有 ${q.options.length} 個選項，要剛好 4 個`);
      if (kind === '探底' && plain(q.options.at(-1).text).trim() !== '不確定') bad(w, '最後一個選項要是「不確定」');
      q.options.forEach((o, i) => {
        const wo = `${w} 選項 ${KEYS[i]}`;
        if (len(o.text) > 38) bad(wo, `${len(o.text)} 字，要縮到 38 字以內`);
        letters(wo, o.text, NAMED); letters(wo, o.text, PAIR);
        letters(`${wo} 的${kind === '探底' ? ' reply' : ' why'}`, kind === '探底' ? o.reply : o.why, NAMED);
        if (kind !== '探底' && !o.correct && !/^(以為|把)/.test(plain(o.misconception).trim())) bad(wo, `misconception 要用「以為」或「把」開頭，現在是「${o.misconception}」`);
      });
      if (kind === '探底') continue;
      const k = q.options.findIndex(o => o.correct);
      right.push({ id: q.id, k });
      if (q.options.every((o, i) => i === k || len(o.text) < len(q.options[k].text))) longest.push(q.id);
    }
    letters(`${at} reteach`, s.reteach, NAMED);
    letters(`${at} deeper`, `${s.deeper.q}\n${s.deeper.a}`, NAMED);
  }
  KEYS.forEach((key, k) => {
    const at = right.filter(r => r.k === k).map(r => r.id);
    if (at.length > right.length / 2) bad('答案位置', `${right.length} 題確認題有 ${at.length} 題的答案在 ${key}（${at.join('、')}），把幾題的選項換順序，任一位置不超過一半`);
  });
  const used = new Set(right.map(r => r.k));
  if (right.length >= 6 && used.size < 3) bad('答案位置', `${right.length} 題確認題的答案只用到 ${[...used].sort().map(k => KEYS[k]).join('、')}，把幾題的選項換順序，至少用到 3 個位置`);
  if (longest.length > right.length * 0.4) bad('選項長度', `${right.length} 題確認題有 ${longest.length} 題的正確選項是唯一最長的（${longest.join('、')}），要降到 40% 以下：縮短正確選項，或把錯誤選項寫得一樣具體`);
  return err;
}

// ---- 審題關卡：tutor/reviews/<章>.json 記下審過的題庫內容，內容一改就失效 ----
const STATES = { missing: '缺題庫', unreviewed: '未審', changed: '審過但題庫後來改了', passed: '通過' };
const reviewFile = (dir, repo) => path.join(repo, 'tutor', 'reviews', `${dir}.json`);
const readReviews = (dir, repo) => (fs.existsSync(reviewFile(dir, repo)) ? JSON.parse(fs.readFileSync(reviewFile(dir, repo), 'utf8')) : {});
/** 只看內容，重新排版 JSON 不算修改 */
const bankHash = (id, repo = REPO) => crypto.createHash('sha256').update(JSON.stringify(loadBank(id, repo))).digest('hex').slice(0, 16);

/** { state: missing | unreviewed | changed | passed, review } */
function reviewOf(id, repo = REPO) {
  if (!listBanks(repo).includes(id)) return { state: 'missing', review: null };
  const [dir, slug] = id.split('/');
  const review = readReviews(dir, repo)[slug] || null;
  if (!review) return { state: 'unreviewed', review };
  let hash = null;
  try { hash = bankHash(id, repo); } catch (e) { /* JSON 壞掉就一定和審過的不同 */ }
  return { state: hash === review.hash ? 'passed' : 'changed', review };
}

function savePass(id, { blind, note }, repo = REPO) {
  const [dir, slug] = id.split('/');
  const all = { ...readReviews(dir, repo), [slug]: { hash: bankHash(id, repo), blind, date: new Date().toLocaleDateString('sv-SE'), ...(note ? { note } : {}) } };
  const file = reviewFile(dir, repo);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2) + '\n');
  fs.renameSync(`${file}.tmp`, file);
}

module.exports = { STATES, pageOf, pageIds, lintBank, bankHash, reviewOf, savePass, listBanks, loadBank, checkBank, checkById, lessonNo, listLessons, resolveLesson, nextLesson, lessonCode, lessonName };
