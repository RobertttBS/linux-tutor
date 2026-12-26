// 使用者自己的 Gemini API key。預設只留在這個分頁，勾選後才留在這台裝置。
// 只會放進送往 Google 的標頭（core/gemini.mjs），不同步、不匯出，也不寫進筆記。
const NAME = 'tutor:key';
const read = s => { try { return s().getItem(NAME) || ''; } catch { return ''; } };
const write = (s, v) => { try { if (v) s().setItem(NAME, v); else s().removeItem(NAME); return true; } catch { return false; } };
const tab = () => sessionStorage, device = () => localStorage;
let memory = ''; // 瀏覽器不給存時，至少這一頁能用

export const getKey = () => read(tab) || read(device) || memory;
export const remembered = () => !!read(device);
export function setKey(text, remember = false) {
  const key = String(text).trim();
  if (!/^[\x21-\x7e]{20,200}$/.test(key)) throw new Error('這不像 API key。請從 Google AI Studio 整串複製，中間不能有空白');
  clearKey(); memory = key;
  return write(remember ? device : tab, key);
}
export function clearKey() { memory = ''; write(tab, ''); write(device, ''); }
