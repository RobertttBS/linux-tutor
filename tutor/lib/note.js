// 把筆記和逐字稿寫進資料夾。內容由 web/core/note.mjs 產生，和瀏覽器版共用
'use strict';
const fs = require('fs');
const path = require('path');
const { unfinished, renderNote, noteName, endInfo, renderTranscript } = require('../web/core/note.mjs');

const cannot = (dir, e) => Object.assign(new Error(`筆記存不進 ${dir}（${e.code}），課還沒結束。請檢查資料夾的權限或空間，再試一次`), { expose: true });
function saveNote({ dir, lesson, page, summary, takeaways, before, now = new Date() }) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw cannot(dir, e); }
  const base = noteName(lesson, page, now);
  const text = renderNote({ lesson, page, summary, takeaways, before, now });
  for (let i = 1; ; i++) {
    const file = path.join(dir, `${base}${i > 1 ? ` (${i})` : ''}.md`);
    try { fs.writeFileSync(file, text, { flag: 'wx' }); return file; } catch (e) { if (e.code !== 'EEXIST') throw cannot(dir, e); }
  }
}

/** 對話全文，和筆記放在一起。語音轉文字可能聽錯，所以不當成筆記內容 */
function saveTranscript({ dir, ...rest }) {
  const { file, text } = renderTranscript(rest);
  fs.writeFileSync(path.join(dir, file), text);
  return file;
}

module.exports = { unfinished, renderNote, endInfo, saveNote, saveTranscript };
