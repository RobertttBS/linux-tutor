// 用 Google 帳號把進度同步到使用者自己的 Drive。沒有後端：token 只在這個分頁，過期要再按一次登入。
// 這一頁不載入 Google 的程式；登入只在設定頁做（settings.mjs）。
import { COURSE } from '../core/course.mjs';
import { createDrive } from './drive.mjs';
import { syncProgress, changedSince, removeRemote } from './sync-core.mjs';
import { SITE } from './site-config.mjs';

const P = window.TutorProgress, SESSION = 'tutor:drive', LAST = 'tutor:sync'; // LAST：本機進度屬於哪個帳號、上次同步的內容 { account, name, text, at, deleted }
const load = (s, k) => { try { return JSON.parse(s().getItem(k)) || {}; } catch { return {}; } };
const store = (s, k, v) => { try { if (v) s().setItem(k, JSON.stringify(v)); else s().removeItem(k); } catch { /* 存不了就要重新登入 */ } };
const tab = () => sessionStorage, device = () => localStorage;
export const configured = !!SITE.googleClientId;

let error = '', busy = null, fails = 0, retryAt = 0; // fails：連續失敗幾次；retryAt：這之前不自動重試
const fns = new Set();
export const onState = f => { fns.add(f); };
const session = () => { const s = load(tab, SESSION); return s.token && s.exp > Date.now() ? s : null; };
const drive = token => createDrive({ token, ...(SITE.driveBase && { base: SITE.driveBase }) });

/** state：off 沒設定、out 沒登入、choose 換了帳號要先選、busy、error、pending 有變更還沒同步、done */
export function state() {
  const last = load(device, LAST), s = session();
  const pending = changedSince(P, last.text);
  const k = !configured ? 'off' : !s ? 'out' : busy ? 'busy' : s.choose ? 'choose' : error ? 'error' : pending ? 'pending' : 'done';
  return { state: k, name: s?.name || last.name || '', at: last.at || 0, pending, used: !!last.account && !last.deleted, error };
}
const LINE = {
  off: () => '進度只存在這個瀏覽器。', choose: () => '換了 Google 帳號，還沒同步。', busy: () => '同步中…', error: s => `沒有同步：${s.error}。`, pending: () => '有新的進度還沒同步。', done: () => '進度已同步到你的 Google Drive。',
  out: s => (!s.used ? '進度只存在這個瀏覽器。' : s.pending ? '有新的進度還沒同步，要重新登入 Google。' : '上次的進度已同步。要繼續同步，請重新登入 Google。'),
};
export const line = () => { const s = state(); return LINE[s.state](s); };
const tell = () => { const t = line(); if (P.sync !== t) { P.sync = t; P.refreshView(); } fns.forEach(f => f()); };

const mine = s => session()?.token === s.token; // 等待時使用者可能已經登出，或換了帳號
const setSession = (s, more) => { if (mine(s)) store(tab, SESSION, { ...session(), ...more }); };

/** 登入完成：認出帳號。和上次不同時先停下來問，不能把別人的進度混進去 */
export async function signedIn({ token, expiresIn }) {
  const account = await drive(token).account();
  store(tab, SESSION, { token, exp: Date.now() + (expiresIn - 60) * 1000, account: account.id, name: account.name });
  error = ''; fails = 0;
  await sync({ byUser: true });
}
/** how：merge 把這台的進度併進新帳號；replace 改用新帳號的進度。真的換成功之前，都還是「等使用者選」 */
export const choose = how => sync({ byUser: true, how });
export function sync({ byUser = false, how = null } = {}) {
  if (busy) return byUser ? busy.then(() => sync({ byUser, how })) : busy; // 使用者選的不能被進行中的同步吃掉
  if (!session()) { tell(); return Promise.resolve(); }
  const once = async () => {
    const s = session(), last = load(device, LAST);
    if (!s) return;
    if (last.deleted && !byUser) return store(tab, SESSION, null); // 別的分頁剛刪掉雲端進度，不能又傳上去
    if (!how && last.account && last.account !== s.account) return setSession(s, { choose: true });
    if (!how && s.choose) return;
    try {
      const own = () => {
        if (!mine(s)) throw new Error('已經登出');
        const same = last.account === s.account && !last.deleted;
        store(device, LAST, { account: s.account, name: s.name, text: same ? last.text : '', at: same ? last.at : 0 });
        setSession(s, { choose: false });
      };
      const text = await syncProgress({ drive: drive(s.token), course: COURSE.tag, progress: P, replace: how === 'replace', own });
      store(device, LAST, { account: s.account, name: s.name, text, at: Date.now() }); error = ''; fails = 0;
    } catch (e) {
      if (!mine(s)) return;
      if (e.status === 401) store(tab, SESSION, null);
      error = e.message.replace(/。$/, '');
      retryAt = Date.now() + retryDelay(++fails);
    }
  };
  busy = locked(once).finally(() => { busy = null; tell(); later(); });
  tell();
  return busy;
}
/** 兩個分頁同時同步會互相蓋掉 */
const locked = f => (navigator.locks ? navigator.locks.request('tutor-sync', f) : f());
/** 只忘掉這台的登入。不撤銷授權，因為撤銷可能讓 Google 刪掉雲端的進度 */
export function signOut() { store(tab, SESSION, null); error = ''; fails = 0; tell(); }
/** 留著帳號：之後換別的帳號登入，還是要先問 */
export async function removeCloud() {
  const s = session(); if (!s) throw new Error('請先登入');
  await locked(async () => {
    await removeRemote({ drive: drive(s.token), course: COURSE.tag });
    const { account, name } = load(device, LAST); store(device, LAST, { account, name, deleted: true });
  });
  signOut();
}

/** 第 n 次連續失敗後等多久：1、2、4、8 分鐘，最多 16 分鐘。隨機少等最多兩成，大家才不會同時重試 */
export const retryDelay = (n, random = Math.random) => Math.min(60000 * 2 ** (n - 1), 16 * 60000) * (1 - random() * 0.2);
let timer = null;
const later = () => { clearTimeout(timer); const s = state().state; if (['pending', 'error'].includes(s)) timer = setTimeout(sync, s === 'error' ? Math.max(0, retryAt - Date.now()) : SITE.syncDelay ?? 5000); };
/** 每一頁都會呼叫：打開時同步一次，之後有變更就在 5 秒後同步 */
export function watch() {
  P.onChange(() => { tell(); later(); });
  tell();
  if (state().state === 'pending' || (session() && Date.now() - (load(device, LAST).at || 0) > 60000)) sync();
}
