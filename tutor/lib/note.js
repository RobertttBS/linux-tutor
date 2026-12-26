// Obsidian 筆記：frontmatter → TODO → 摘要 callout → 正文
// Note structure 的細節還沒定，收到之後改這個檔案。
'use strict';
const fs = require('fs');
const path = require('path');
const { conclusion } = require('./page');
const { lessonNo, lessonCode } = require('./bank');
const { COURSE } = require('./config');

const pad = n => String(n).padStart(2, '0');
const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = d => `${pad(d.getHours())}${pad(d.getMinutes())}`;
const one = s => String(s ?? '').replace(/\s+/g, ' ').trim();
/** 標題前面加章回（Ch5-5），很多回的筆記才分得開 */
const titled = (lesson, page) => { const n = lessonNo(lesson.bank.id); return `${n ? `Ch${lessonCode(n)} ` : ''}${page.title}`; };
const LABEL = { passed: '通過', review: '待複習', skipped: '跳過', open: '未完成' };

/** before：以前的結果（節 → 狀態）。以前通過的，這次跳過或沒上到，也不用再補；以前待複習的，仍然是待複習 */
const unfinished = (lesson, before = new Map()) => lesson.scope
  .map(r => (['open', 'skipped'].includes(r.status) && before.get(r.n) === 'review' ? { ...r, status: 'review', earlier: true } : r))
  .filter(r => r.status === 'review' || (r.status !== 'passed' && before.get(r.n) !== 'passed'));

function renderNote({ lesson, page, summary, takeaways = [], before, now = new Date() }) {
  const scope = lesson.scope, open = unfinished(lesson, before), wip = open.length > 0;
  const L = [];
  L.push('---', `title: ${JSON.stringify(`${titled(lesson, page)}（蘇格拉底對話）`)}`, `date: ${day(now)}`, 'tags:', `  - ${COURSE.tag}`, '  - socratic');
  if (wip) L.push('  - wip');
  L.push(`source: ${JSON.stringify(lesson.bank.page)}`, '---', '');

  const todo = [];
  for (const r of open) {
    const miss = r.confirm.map(c => c.misconception).filter(Boolean);
    if (r.status === 'review') todo.push(`- [ ] 複習第 ${r.n} 節「${r.title}」：${r.earlier ? '以前' : ''}兩題確認題都沒過${miss.length ? `，卡在「${miss.join('」和「')}」` : ''}。`);
    if (r.status === 'skipped') todo.push(`- [ ] 補上第 ${r.n} 節「${r.title}」：這次跳過，還沒確認。`);
  }
  // 話題剛好寫成「複習第 n 節「…」」時加上前綴，讀進度時才不會當成那一節的狀態
  for (const d of lesson.deferred) todo.push(`- [ ] ${one(d.topic).replace(/^(?=(?:複習|補上)第 \d+ 節「)/, '話題：')}：${one(d.reason)}${d.source === 'user_deferred' ? '（你說下次再看）' : ''}`);
  if (todo.length) L.push('## TODO — Next Steps', '', ...todo, '');

  const pass = scope.filter(r => r.status === 'passed').length;
  const end = Math.max(lesson.furthest ?? lesson.section.n, lesson.section.n);
  L.push('> [!summary] 這次的重點', `> 走過第 ${scope[0].n}${end > scope[0].n ? ` 到第 ${end}` : ''} 節，${pass} / ${scope.length} 節通過確認。`);
  if (one(summary)) L.push('>', `> ${one(summary)}（家教整理，未核對）`);
  L.push('');
  if (wip) L.push(`> [!warning] ${open.every(r => r.status === 'review') ? '還有待複習的節' : '還沒走完'}`, ...open.map(r => `> - 第 ${r.n} 節「${r.title}」：${LABEL[r.status]}`), '');

  const said = takeaways.map(one).filter(Boolean).slice(0, 5);
  if (said.length) L.push('## 我說出來的理解', '', '家教整理，未核對。', '', ...said.map(t => `- ${t}`), '');

  for (const r of scope) {
    if (!r.probe && !r.confirm.length) continue;
    L.push(`## ${r.n}. ${r.title}`, '', conclusion(page.sections[r.n - 1]), '');
    if (r.probe) L.push(`- **一開始的想法**：${r.probe.text}`);
    r.confirm.forEach((c, i) => L.push(`- **確認題 ${i + 1}**：${c.question}`, `  - 我選「${c.text}」，${c.correct ? '答對。' : !c.choice ? '看了講解。' : `沒答對${c.misconception ? `。誤解：${c.misconception}` : ''}。`}`));
    L.push('');
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const cannot = (dir, e) => Object.assign(new Error(`筆記存不進 ${dir}（${e.code}），課還沒結束。請檢查資料夾的權限或空間，再試一次`), { expose: true });
function saveNote({ dir, lesson, page, summary, takeaways, before, now = new Date() }) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw cannot(dir, e); }
  const base = `${day(now)} ${time(now)} ${titled(lesson, page)}`.replace(/[\\/:*?"<>|#^[\]]/g, '-');
  const text = renderNote({ lesson, page, summary, takeaways, before, now });
  for (let i = 1; ; i++) {
    const file = path.join(dir, `${base}${i > 1 ? ` (${i})` : ''}.md`);
    try { fs.writeFileSync(file, text, { flag: 'wx' }); return file; } catch (e) { if (e.code !== 'EEXIST') throw cannot(dir, e); }
  }
}

const WHO = { me: '我', tutor: '家教', question: '題目', graded: '作答' };
/** 對話全文，和筆記放在一起。語音轉文字可能聽錯，所以不當成筆記內容 */
function saveTranscript({ dir, note, lesson, page, lines }) {
  const L = ['---', `title: ${JSON.stringify(`${titled(lesson, page)}（逐字稿）`)}`, 'tags:', `  - ${COURSE.tag}`, '  - transcript', '---', '', `筆記：[[${note.replace(/\.md$/, '')}]]。語音自動轉成文字，可能有錯字。`, ''];
  for (const l of lines) {
    const text = one(l?.text).replace(/</g, '\\<'), d = new Date(l?.t);
    if (!text) continue;
    if (l.who === 'section') L.push(`## ${text}`, '');
    else if (Object.hasOwn(WHO, l.who)) L.push(`**${isNaN(d) ? '' : `${d.toTimeString().slice(0, 8)} `}${WHO[l.who]}**：${text}`, '');
  }
  const file = note.replace(/\.md$/, ' 逐字稿.md');
  fs.writeFileSync(path.join(dir, file), L.join('\n').trimEnd() + '\n');
  return file;
}

module.exports = { unfinished, renderNote, saveNote, saveTranscript };
