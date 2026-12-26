// 進度的格式與合併。{ 題庫 id: { 節: { s: 狀態, by: 誰標的, at: 毫秒 } } }
// s 是 open 且有 at 的，是刪除標記：在這台改回「沒學過」，合併時才不會被另一台的舊結果蓋回來。
const RANK = { open: 0, review: 1, passed: 2 };
const MAX_AT = Date.UTC(2100, 0); // 更晚的一定是壞資料；留著的話，之後怎麼改都比不過它
const BY = new Set(['quiz', 'manual', 'lesson']);

/** 只留下格式正確的項目。資料可能來自雲端或匯入的檔案，不能直接相信 */
function cleanProgress(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, sections] of Object.entries(raw)) {
    if (!/^\d+-[\w-]+\/\d+-[\w-]+$/.test(id) || !sections || typeof sections !== 'object') continue;
    const kept = {};
    for (const [n, m] of Object.entries(sections)) {
      if (!/^[1-9]\d?$/.test(n) || !m || !Object.hasOwn(RANK, m.s)) continue;
      kept[n] = { s: m.s, by: BY.has(m.by) ? m.by : 'manual', at: m.at > 0 && m.at < MAX_AT ? m.at : 0 }; // 舊格式沒有時間，當成最舊
    }
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
}

/** 較晚標的為準。同時間（多半是沒有時間的舊資料）取學得比較多的，兩台算出來才會一樣 */
const later = (a, b) => (a.at !== b.at ? (a.at > b.at ? a : b) : RANK[a.s] !== RANK[b.s] ? (RANK[a.s] > RANK[b.s] ? a : b) : a.by >= b.by ? a : b);

/** 合併兩份進度。順序不影響結果，重複合併也不會變 */
function mergeProgress(a, b) {
  const x = cleanProgress(a), y = cleanProgress(b), out = {};
  for (const id of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
    out[id] = {};
    const p = x[id] || {}, q = y[id] || {};
    for (const n of [...new Set([...Object.keys(p), ...Object.keys(q)])].sort((i, j) => i - j)) out[id][n] = p[n] && q[n] ? later(p[n], q[n]) : p[n] || q[n];
  }
  return out;
}

const FORMAT = 1;
/** 匯出檔和雲端檔用同一種格式 */
const pack = (course, progress) => ({ format: FORMAT, course, progress: mergeProgress(progress, {}) });
function unpack(course, file) {
  if (!file || typeof file !== 'object' || !file.progress) throw new Error('這不是學習進度檔');
  if (file.course !== course) throw new Error('這是另一套教材的進度');
  if (file.format !== FORMAT) throw new Error('這份進度是較新的版本存的，請重新整理頁面後再試');
  return cleanProgress(file.progress);
}

export { cleanProgress, mergeProgress, pack, unpack };
