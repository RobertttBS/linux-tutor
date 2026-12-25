// 題庫：載入、列出、檢查
'use strict';
const fs = require('fs');
const path = require('path');
const { REPO, loadPage, sectionText, norm } = require('./page');

const LEVELS = new Set(['solid', 'partial', 'misconception', 'unsure']);

function listBanks(repo = REPO) {
  const root = path.join(repo, 'tutor', 'bank');
  const ids = [];
  for (const dir of fs.readdirSync(root).sort()) {
    const d = path.join(root, dir);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).sort()) if (f.endsWith('.json')) ids.push(`${dir}/${f.slice(0, -5)}`);
  }
  return ids;
}

function loadBank(id, repo = REPO) {
  if (!listBanks(repo).includes(id)) throw new Error(`沒有這份題庫：${id}`);
  const bank = JSON.parse(fs.readFileSync(path.join(repo, 'tutor', 'bank', `${id}.json`), 'utf8'));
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
function pageIds(repo) {
  const root = path.join(repo, 'codestory');
  return fs.readdirSync(root).filter(d => /^\d+-/.test(d)).flatMap(d =>
    fs.readdirSync(path.join(root, d)).filter(f => /^\d+-.*\.html$/.test(f)).map(f => `${d}/${f.slice(0, -5)}`));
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

const checkById = (id, repo = REPO) => { const b = loadBank(id, repo); return checkBank(b, loadPage(b.page, repo)); };

module.exports = { listBanks, loadBank, checkBank, checkById, lessonNo, listLessons, resolveLesson, nextLesson, lessonCode, lessonName };
