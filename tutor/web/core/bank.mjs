// 題庫的編號與檢查，不讀檔
import { norm, sectionText } from './page.mjs';

const LEVELS = new Set(['solid', 'partial', 'misconception', 'unsure']);

/** 題庫 id（NN-章/NN-回）→ { ch, no }；不是這個格式就回傳 null */
function lessonNo(id) {
  const m = String(id ?? '').match(/^(\d+)-[^/]*\/(\d+)-/);
  return m && { ch: Number(m[1]), no: Number(m[2]) };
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

export { checkBank, lessonNo, lessonCode, lessonName };
