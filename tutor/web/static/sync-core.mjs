// 進度同步的規則。不碰畫面，也不碰 Google 的登入，所以可以在 Node 裡測試。
import { mergeProgress, pack, unpack } from '../core/merge.mjs';

const text = p => JSON.stringify(mergeProgress(p, {}));
/**
 * 讀雲端 → 和本機合併 → 本機換成合併結果 → 雲端不同才寫回。
 * 兩台同時寫時，後寫的可能蓋掉先寫的；先寫的那台下次同步會再補回去，因為合併結果和雲端不同。
 * own：本機換成合併結果的前一刻呼叫。從那時起，本機的進度就屬於這個帳號；丟出錯誤就什麼都不改。
 * 回傳寫上雲端的內容，用來判斷之後有沒有新的變更。
 */
export async function syncProgress({ drive, course, progress, replace = false, own = () => {} }) {
  const name = `${course}-progress.json`, ids = await drive.list(name);
  let remote = {};
  for (const id of ids) remote = mergeProgress(remote, unpack(course, await drive.read(id)));
  const merged = replace ? remote : mergeProgress(progress.all(), remote); // 讀完雲端才讀本機，等待時的作答也算進去
  own();
  progress.replace(merged);
  if (!ids.length) { if (Object.keys(merged).length) await drive.create(name, pack(course, merged)); }
  else if (text(merged) !== text(remote) || ids.length > 1) {
    await drive.update(ids[0], pack(course, merged));
    for (const id of ids.slice(1)) await drive.remove(id); // 兩台第一次同時同步會各建一個檔
  }
  return text(merged);
}
export const changedSince = (progress, last) => text(progress.all()) !== (last || '{}');
export async function removeRemote({ drive, course }) { for (const id of await drive.list(`${course}-progress.json`)) await drive.remove(id); }
