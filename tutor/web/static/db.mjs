// 瀏覽器裡的課堂存檔和筆記（IndexedDB）。只在這台裝置，不會送出去
import { COURSE } from '../core/course.mjs';

const NAME = `tutor-${COURSE.tag}`, STORES = { lessons: 'bank', notes: 'file' };
let opening = null;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { for (const [s, keyPath] of Object.entries(STORES)) r.result.createObjectStore(s, { keyPath }); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); };
  r.onerror = () => no(r.error);
}).catch(e => { opening = null; throw e; }));
const run = (store, mode, f) => open().then(db => new Promise((ok, no) => {
  const tx = db.transaction(store, mode), r = f(tx.objectStore(store));
  tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error);
}));

export const db = {
  get: (store, key) => run(store, 'readonly', s => s.get(key)),
  all: store => run(store, 'readonly', s => s.getAll()),
  put: (store, value) => run(store, 'readwrite', s => s.put(value)),
  del: (store, key) => run(store, 'readwrite', s => s.delete(key)),
  clear: store => run(store, 'readwrite', s => s.clear()),
};
