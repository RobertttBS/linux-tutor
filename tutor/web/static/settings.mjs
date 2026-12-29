// 設定頁：API key、Google 登入、筆記、備份、清除
import { COURSE } from '../core/course.mjs';
import { mergeProgress, pack, unpack } from '../core/merge.mjs';
import { db } from './db.mjs';
import { getKey, clearKey, remembered } from './keys.mjs';
import { keyForm } from './key-form.mjs';
import { noteButtons, save } from './panel.mjs';
import * as sync from './sync.mjs';
import { wipeStats } from '../stats.mjs';
import { SITE } from './site-config.mjs';

const P = window.TutorProgress, $ = s => document.querySelector(s);
const button = (text, f, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = `tq-btn ${cls}`; b.textContent = text; b.addEventListener('click', () => f(b)); return b; };
/** 清掉就回不來的，要按第二次 */
const sure = (text, f) => button(text, b => { if (b.dataset.sure) return f(b); b.dataset.sure = '1'; b.textContent = `確定${text}？再按一次`; setTimeout(() => { delete b.dataset.sure; b.textContent = text; }, 5000); }, 'quiet');
const say = (id, text, bad) => { const p = $(`#${id} .st`); p.textContent = text; p.className = `st ${bad ? 'err' : ''}`; };

// ---- API key ----
function drawKey(edit) {
  const box = $('#key .box');
  if (!getKey() || edit) { say('key', getKey() ? '' : '還沒有 key。只有語音家教需要，讀教材和作答不用。'); return box.replaceChildren(keyForm({ done: () => drawKey(), privacy: 'privacy.html' })); }
  say('key', remembered() ? '已儲存在這台裝置。' : '已儲存，關掉這個分頁就清除。');
  const row = document.createElement('div'); row.className = 'row';
  row.append(button('換一把', () => drawKey(true)), button('移除', () => { clearKey(); drawKey(); }, 'quiet'));
  box.replaceChildren(row);
}

// ---- Google 登入 ----
let google = null; // 先載好，按下去才能馬上開視窗，不會被瀏覽器擋
const loadGoogle = () => (google ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = SITE.gisSrc || 'https://accounts.google.com/gsi/client';
  s.onload = () => ok(window.google.accounts.oauth2); s.onerror = () => { google = null; no(new Error('載入不了 Google 登入，可能被瀏覽器或外掛擋住')); };
  document.head.append(s);
}));
let oauth = null, loginError = '';
function signIn() {
  loginError = '';
  if (!oauth) { loginError = 'Google 登入還在載入，請再按一次'; return drawDrive(); }
  const scope = 'https://www.googleapis.com/auth/drive.appdata';
  const fail = m => { loginError = m; drawDrive(); };
  oauth.initTokenClient({
    client_id: SITE.googleClientId, scope,
    callback: r => {
      if (r.error) return fail(r.error === 'access_denied' ? '你取消了登入' : `Google 登入失敗：${r.error}`);
      if (!oauth.hasGrantedAllScopes(r, scope)) return fail('沒有勾選應用程式資料的權限，所以不能同步。請再登入一次並勾選');
      sync.signedIn({ token: r.access_token, expiresIn: Number(r.expires_in) }).catch(e => fail(e.message));
    },
    error_callback: e => fail(e.type === 'popup_failed_to_open' ? '瀏覽器擋住了登入視窗，請允許彈出式視窗' : e.type === 'popup_closed' ? '登入視窗關掉了，還沒有登入' : 'Google 登入失敗，請再試一次'),
  }).requestAccessToken();
}
let nowButton = null; // 登入中的那一排按鈕只畫一次：同步狀態常變，重畫會洗掉「再按一次」和焦點
function drawDrive() {
  const s = sync.state(), row = $('#drive .row'), when = s.at ? `上次同步：${new Date(s.at).toLocaleString('zh-TW')}。` : '';
  const login = text => button(text, signIn, 'main'), out = button('登出', () => { loginError = ''; sync.signOut(); }, 'quiet');
  const cloud = sure('刪除雲端進度', b => { b.disabled = true; sync.removeCloud().then(() => say('drive', '雲端的進度已刪除，也已登出。這台的進度還在。其他裝置如果還登入著，下次同步會再建立。')).catch(e => { say('drive', e.message, true); b.disabled = false; }); });
  if (['off', 'out', 'choose'].includes(s.state)) nowButton = null;
  if (s.state === 'off') { say('drive', '這個網站還沒有開放 Google 登入。可以先用下面的匯出和匯入。'); return row.replaceChildren(); }
  if (s.state === 'out') { say('drive', loginError || s.error || `${sync.line()}${when}`, !!(loginError || s.error)); return row.replaceChildren(login('用 Google 帳號登入')); }
  if (s.state === 'choose') {
    say('drive', `${s.error ? `沒有換成功：${s.error}。` : ''}你換成「${s.name}」登入。這台裝置的進度來自另一個帳號，要怎麼處理？${s.pending ? '其中有些還沒同步，選「改用」就會消失；想留著，先用下面的匯出。' : ''}`, !!s.error);
    return row.replaceChildren(button('改用這個帳號的進度', () => sync.choose('replace'), 'main'), button('把這台的進度併進這個帳號', () => sync.choose('merge')), out);
  }
  say('drive', `已登入：${s.name}。${sync.line()}${s.state === 'busy' ? '' : when}`, s.state === 'error');
  if (!nowButton) { nowButton = button('立即同步', () => sync.sync()); row.replaceChildren(nowButton, out, cloud); }
  nowButton.disabled = s.state === 'busy';
}

// ---- 筆記 ----
async function drawNotes() {
  const ul = $('.notes'), all = await db.all('notes').catch(e => (e?.code === 'db-timeout' ? e : []));
  if (!Array.isArray(all)) { const li = document.createElement('li'); li.textContent = all.message; return ul.replaceChildren(li); } // 讀不到，不能說成沒有筆記
  ul.replaceChildren(...all.sort((a, b) => b.at - a.at).map(n => {
    const li = document.createElement('li'), b = document.createElement('b'); b.textContent = n.file.replace(/\.md$/, '');
    const row = noteButtons(n); row.append(sure('刪除', () => db.del('notes', n.file).then(drawNotes)));
    li.append(b, row); return li;
  }));
  if (!all.length) { const li = document.createElement('li'); li.textContent = '還沒有筆記。上完一堂語音課就會出現。'; ul.append(li); }
}

// ---- 備份與清除 ----
const file = $('#backup input');
$('[data-do=export]').addEventListener('click', () => { save(`${COURSE.tag}-progress.json`, JSON.stringify(pack(COURSE.tag, P.all()), null, 1), 'application/json'); say('backup', '已匯出。檔案裡只有進度，沒有 API key 和筆記。'); });
$('[data-do=import]').addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const f = file.files[0]; if (!f) return;
  try {
    if (f.size > 2e6) throw new Error('檔案太大，不像學習進度檔');
    let j; try { j = JSON.parse(await f.text()); } catch { throw new Error('這個檔不是正確的 JSON'); }
    P.replace(mergeProgress(P.all(), unpack(COURSE.tag, j))); say('backup', P.error || '已匯入並合併。', !!P.error);
  } catch (e) { say('backup', e.message, true); }
  file.value = '';
});
$('[data-do=wipe]').replaceWith(sure('全部清除', async () => {
  try {
    clearKey(); // 最重要的先清
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith('tutor:')) s.removeItem(k);
    wipeStats(localStorage); localStorage.removeItem('study-count-cache'); // 名稱同 stats-cache.mjs
    const late = new Promise((_, no) => setTimeout(no, 5000));
    await Promise.race([Promise.all([db.clear('notes'), db.clear('lessons')]), late]);
    location.reload();
  } catch { say('wipe', '筆記沒有清掉，其他已經清掉。請關掉這個網站的其他分頁再試，或到瀏覽器設定清除這個網站的資料。', true); }
}));

sync.onState(drawDrive);
drawKey(); drawDrive(); drawNotes();
if (sync.configured) loadGoogle().then(o => { oauth = o; }).catch(e => { loginError = e.message; drawDrive(); });
