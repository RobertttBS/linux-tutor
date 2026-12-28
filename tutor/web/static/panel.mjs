// 網站版的家教面板用到的瀏覽器功能：課堂、API key、下載筆記
import { COURSE, GEMINI } from '../core/course.mjs';
import { extractData } from '../core/page.mjs';
import { createApi } from './api.mjs';
import { db } from './db.mjs';
import { getKey } from './keys.mjs';
import { keyForm as form, hasKey } from './key-form.mjs';
import { SITE } from './site-config.mjs';

const ROOT = new URL('../../../', import.meta.url);
/** 教材就是現在這一頁，不用再下載；題庫的「依據」不在頁面裡，要另外讀 */
export async function load(id) {
  const r = await fetch(new URL(`tutor/bank/${id}.json`, ROOT)).catch(() => { throw new Error('讀不到題庫，請檢查網路後再試一次'); });
  if (!r.ok) throw new Error('讀不到這一回的題庫，請重新整理頁面');
  const script = [...document.scripts].find(s => /^const D = \{/m.test(s.textContent));
  return { bank: { id, ...await r.json() }, page: extractData(script.textContent) };
}
/** 兩個分頁同時上同一回會互相蓋掉存檔 */
const lock = name => new Promise((ok, no) => {
  if (!navigator.locks) return ok(() => {});
  navigator.locks.request(name, { ifAvailable: true }, l => (l ? new Promise(release => ok(release)) : ok(null))).catch(no);
});

export function save(file, text, type = 'text/markdown') {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  a.href = url; a.download = file; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
/** 下載筆記和逐字稿的按鈕 */
export function noteButtons(n) {
  const el = document.createElement('div'); el.className = 'tv-dl';
  for (const [label, f] of [['下載筆記', n], ['下載逐字稿', n.transcript]]) {
    if (!f) continue;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tq-btn'; b.textContent = label;
    b.addEventListener('click', () => save(f.file, f.text)); el.append(b);
  }
  return el;
}

export const mock = !!SITE.mock;
export const api = createApi({ cfg: { ...GEMINI, ...SITE.gemini }, load, db, progress: window.TutorProgress, getKey, lock });
export const downloads = async e => noteButtons(await api('note', { file: e.file }));
export const keyForm = done => form({ done, privacy: new URL('privacy.html', ROOT).href });
export { hasKey, COURSE };
