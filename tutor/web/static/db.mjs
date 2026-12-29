// 瀏覽器裡的課堂存檔和筆記（IndexedDB）。只在這台裝置，不會送出去
import { COURSE } from '../core/course.mjs';

const NAME = `tutor-${COURSE.tag}`, STORES = { lessons: 'bank', notes: 'file' };
const WAIT = 5000;
/** 瀏覽器偶爾完全不回應（例如第一次建立時就重新載入），不成功也不報錯。code 讓呼叫的人分得出「沒有資料」和「不知道有沒有」 */
const stuck = () => Object.assign(new Error('瀏覽器的存檔沒有回應。請重新整理頁面再試；還是一樣，就關掉這個網站的其他分頁。以前的紀錄沒有被改動'), { code: 'db-timeout' });

/** idb、wait 只給測試換 */
export function createDb({ idb = () => indexedDB, wait = WAIT } = {}) {
  let opening = null;
  const open = () => {
    if (opening) return opening;
    const mine = new Promise((ok, no) => {
      let late = false;
      const r = idb().open(NAME, 1), timer = setTimeout(() => { late = true; no(stuck()); }, wait);
      r.onupgradeneeded = () => { for (const [s, keyPath] of Object.entries(STORES)) r.result.createObjectStore(s, { keyPath }); };
      r.onsuccess = () => {
        clearTimeout(timer);
        if (late) return r.result.close(); // 已經放棄這一次，留著會擋住之後的清除和升級
        r.result.onversionchange = () => { r.result.close(); if (opening === mine) opening = null; }; ok(r.result);
      };
      r.onerror = () => { clearTimeout(timer); no(r.error); };
    });
    opening = mine;
    mine.catch(() => { if (opening === mine) opening = null; }); // 下次重新開
    return mine;
  };
  const run = (store, mode, f) => open().then(db => new Promise((ok, no) => {
    const tx = db.transaction(store, mode), r = f(tx.objectStore(store));
    // 逾時就取消，不會晚一點又寫進去
    const timer = setTimeout(() => { no(stuck()); opening = null; try { tx.abort(); } catch { /* 剛好做完 */ } db.close(); }, wait), end = g => () => { clearTimeout(timer); g(); };
    tx.oncomplete = end(() => ok(r.result)); tx.onerror = tx.onabort = end(() => no(tx.error));
  }));
  return {
    get: (store, key) => run(store, 'readonly', s => s.get(key)),
    all: store => run(store, 'readonly', s => s.getAll()),
    put: (store, value) => run(store, 'readwrite', s => s.put(value)),
    del: (store, key) => run(store, 'readwrite', s => s.delete(key)),
    clear: store => run(store, 'readwrite', s => s.clear()),
  };
}
export const db = createDb();
