// 學習進度：下課筆記，加上讀者在本機頁面上標的（學習進度.json）。兩者放在同一個筆記資料夾。
// 筆記只讀 lib/note.js 寫出的格式，使用者手動改過的筆記也以現在的內容為準。
'use strict';
const fs = require('fs');
const path = require('path');
const { listLessons, loadBank, lessonCode, lessonName } = require('./bank');

const STATUS = { 未完成: 'open', 待複習: 'review', 跳過: 'skipped' };
const LABEL = { open: '還沒上完', review: '待複習', skipped: '上次跳過' };
const MARKS = '學習進度.json';

/** { 題庫 id: { 節: { status, by, at } } }。檔案壞掉時停下來，不能當成空的蓋掉 */
function readMarks(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, MARKS), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  let marks;
  try { marks = JSON.parse(text); } catch { /* 下面一起報錯 */ }
  if (!marks || typeof marks !== 'object' || Array.isArray(marks)) throw Object.assign(new Error(`${path.join(dir, MARKS)} 不是正確的 JSON，請修好或移走它`), { expose: true });
  return marks;
}
function writeMarks(dir, marks) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, MARKS), tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(marks, null, 1) + '\n');
  fs.renameSync(tmp, file);
}
/** by：quiz 是頁面上的選擇題，manual 是讀者自己標的 */
function setMark(dir, id, n, status, by, now = new Date()) {
  const marks = readMarks(dir);
  marks[id] = { ...marks[id], [n]: { status, by, at: now.toISOString() } };
  writeMarks(dir, marks);
}
/** 拿掉符合條件的標記，之後以筆記為準 */
function clearMarks(dir, id, match) {
  const marks = readMarks(dir);
  if (!marks[id]) return;
  const rest = Object.entries(marks[id]).filter(([n, m]) => !match({ n: Number(n), ...m }));
  if (rest.length === Object.keys(marks[id]).length) return;
  if (rest.length) marks[id] = Object.fromEntries(rest); else delete marks[id];
  writeMarks(dir, marks);
}

/** 一份筆記 → { page, date, sections: Map(節 → 狀態), ticked: 打勾的節 }；不是上課筆記就是 null */
function parseNote(text, total) {
  const page = text.match(/^source: "?(codestory\/[^"\n]+\.html)"?\s*$/m)?.[1];
  const from = Number(text.match(/^> 走過第 (\d+)/m)?.[1]);
  const count = page && total(page);
  if (!count || !(from >= 1 && from <= count)) return null;
  const sections = new Map(), ticked = new Set();
  for (let n = from; n <= count; n++) sections.set(n, 'passed');
  for (const [, n, label] of text.matchAll(/^> - 第 (\d+) 節「.*」：(未完成|待複習|跳過)\s*$/gm)) if (sections.has(+n)) sections.set(+n, STATUS[label]);
  // 使用者在 TODO 打勾，就算補完了。節後面要接「標題」，「複習第 2 節的走訪」這種記下的話題不算
  for (const [, box, verb, n] of text.matchAll(/^- \[([ xX])\] (複習|補上)第 (\d+) 節「/gm)) {
    if (!sections.has(+n)) continue;
    sections.set(+n, box !== ' ' ? 'passed' : verb === '複習' ? 'review' : 'skipped');
    if (box !== ' ') ticked.add(+n);
  }
  return { page, date: text.match(/^date: (\S+)/m)?.[1] || '', sections, ticked };
}

const pad = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;

/** 有紀錄的回，最近上的排最前面 */
function readProgress({ dir, repo }) {
  let files;
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.md')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const lessons = listLessons(repo), byPage = new Map(lessons.map(l => [l.page, l]));
  const counts = new Map();
  const total = page => {
    if (!byPage.has(page)) return 0;
    if (!counts.has(page)) counts.set(page, loadBank(byPage.get(page).id, repo).sections.length);
    return counts.get(page);
  };
  const notes = [];
  for (const f of files) {
    const file = path.join(dir, f), note = parseNote(fs.readFileSync(file, 'utf8'), total);
    if (note) notes.push({ ...note, at: f.match(/^\d{4}-\d\d-\d\d \d{4}/)?.[0] || note.date, mtime: fs.statSync(file).mtimeMs });
  }
  notes.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.mtime - b.mtime));
  const out = new Map();
  for (const { page, at, sections, ticked, mtime } of notes) {
    const x = out.get(page) || { lesson: byPage.get(page), total: total(page), sections: new Map(), ticked: new Map(), noted: true };
    // 以前通過或待複習的，不因為後來跳過或沒上到就退回
    for (const [n, s] of sections) if (!(['passed', 'review'].includes(x.sections.get(n)) && (s === 'open' || s === 'skipped'))) x.sections.set(n, s);
    for (const n of ticked) x.ticked.set(n, mtime);
    x.at = at; x.from = Math.min(...sections.keys()); // 最近一堂課從哪一節開始
    out.delete(page); out.set(page, x);
  }
  // 頁面上標的。下課時會清掉這堂課確認過的節，所以留下來的都比筆記新；只有之後在筆記打勾的例外
  const marks = readMarks(dir);
  for (const l of lessons) {
    if (!marks[l.id]) continue;
    const x = out.get(l.page) || { lesson: l, total: total(l.page), sections: new Map(), ticked: new Map(), at: '' };
    for (const [n, m] of Object.entries(marks[l.id])) {
      if (!(n >= 1 && n <= x.total)) continue;
      const when = new Date(m.at);
      if (!(m.status !== 'passed' && x.ticked.get(+n) > when.getTime())) x.sections.set(+n, m.status);
      if (stamp(when) > x.at) x.at = stamp(when);
    }
    out.set(l.page, x);
  }
  return [...out.values()].reverse().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .filter(x => x.noted || [...x.sections.values()].some(s => s !== 'open')).map(x => {
      const left = [];
      for (let n = 1; n <= x.total; n++) if (x.sections.get(n) !== 'passed') left.push({ n, status: x.sections.get(n) || 'open' });
      return { lesson: x.lesson, at: x.at, from: x.from || 1, total: x.total, sections: x.sections, left };
    });
}
const leftText = left => Object.keys(LABEL).map(s => [s, left.filter(x => x.status === s).map(x => x.n)]).filter(([, ns]) => ns.length)
  .map(([s, ns]) => `第 ${ns.join('、')} 節${LABEL[s]}`).join('，');

/** 下次從哪一節接著上：先上還沒上過的，都上過了才回去複習 */
const resumeAt = left => (left.find(x => x.status !== 'review') || left[0])?.n;

/** 和下課時說的一致：先接最近那堂課的範圍，都好了才回頭補前面的 */
const resumeFrom = p => resumeAt(p.left.filter(x => x.n >= p.from)) ?? resumeAt(p.left);

/** 最多 2 個建議。active 是還沒下課的那一堂：{ bank, section } */
function suggest(progress, active, repo) {
  const all = listLessons(repo), done = new Set(progress.filter(p => !p.left.length).map(p => p.lesson.id));
  const out = [], used = new Set();
  const add = (lesson, what, n) => { if (lesson && !used.has(lesson.id)) { used.add(lesson.id); out.push({ text: `${what}：${lessonName(lesson)}`, args: `${lessonCode(lesson)}${n ? ` ${n}` : ''}`, id: lesson.id, n: n || 1 }); } };
  const makeUp = p => add(p.lesson, leftText(p.left), resumeFrom(p));
  const activeLesson = active && all.find(l => l.id === active.bank);
  if (activeLesson) add(activeLesson, `還沒下課，接續第 ${active.section} 節`);
  if (activeLesson) Object.assign(out[0], { n: active.section });
  const last = activeLesson || progress[0]?.lesson;
  if (!last) { add(all[0], '從頭開始'); return out; }
  if (!activeLesson && progress[0].left.length) makeUp(progress[0]);
  const next = all.slice(all.findIndex(l => l.id === last.id) + 1).find(l => !done.has(l.id));
  if (next) {
    const p = progress.find(x => x.lesson.id === next.id);
    if (p) makeUp(p); else add(next, '接著上');
  }
  for (const p of progress) if (p.left.length) makeUp(p);
  return out.slice(0, 2);
}

module.exports = { MARKS, readMarks, setMark, clearMarks, parseNote, readProgress, suggest, resumeAt, resumeFrom, leftText };
