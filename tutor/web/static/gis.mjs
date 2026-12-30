// 載入 Google 的登入程式。設定頁的 Drive 同步和學習排名共用，只載一次。
import { SITE } from './site-config.mjs';

const FAIL = '載入不了 Google 登入，可能被瀏覽器或外掛擋住';

/** 回傳 load()：成功給 google.accounts，失敗馬上丟錯。失敗後再叫一次會重新載入 */
export function createLoader({ src, doc = globalThis.document, win = globalThis.window, wait = 10000 }) {
  let going = null;
  return () => (going ??= new Promise((ok, no) => {
    if (win.google?.accounts?.oauth2) return ok(win.google.accounts); // 上次逾時之後才載完的，直接用
    const s = doc.createElement('script'), fail = () => { clearTimeout(timer); going = s.onload = s.onerror = null; s.remove(); no(new Error(FAIL)); };
    const timer = setTimeout(fail, wait); // 連線卡住時，onload 和 onerror 都不會來
    s.onload = () => { const g = win.google?.accounts; if (!g?.oauth2) return fail(); clearTimeout(timer); ok(g); }; // 有的外掛會換成空的檔案，照樣算載入成功
    s.onerror = fail; s.src = src; doc.head.append(s);
  }));
}
export const loadGoogle = createLoader({ src: SITE.gisSrc || 'https://accounts.google.com/gsi/client' });
