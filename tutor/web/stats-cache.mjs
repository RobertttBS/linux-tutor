// 每堂課的人數在這個瀏覽器共用 30 分鐘，換頁不用每次都問伺服器。只有這個網站用（stats-site.mjs）。
// 自己剛送出的紀錄會併進來，所以自己的數字不會慢。別人的最多晚 30 分鐘。

/** { at: 向伺服器拿的時間, lessons }。不用 tutor: 開頭，不然 tour.js 會以為讀者已經用過，不出現使用導覽 */
export const CACHE = 'study-count-cache';
export const TTL = 30 * 60000;

/** 給 createStats 用的 fetch。只管 /api/stats，其他原樣送出 */
export function cachedFetch({ ls, fetchImpl = (...a) => fetch(...a), now = () => Date.now() }) {
  const raw = () => { try { return ls.getItem(CACHE); } catch { return null; } };
  const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const read = () => { try { const c = JSON.parse(raw()); return isMap(c?.lessons) ? c : null; } catch { return null; } };
  const put = c => { try { ls.setItem(CACHE, JSON.stringify(c)); } catch { /* 不准存：每次都問伺服器 */ } };
  return async (path, init = {}) => {
    if (path !== '/api/stats') return fetchImpl(path, init);
    const get = init.method === 'GET', c = get && read(), before = raw();
    if (c && c.at <= now() && now() - c.at < TTL) return Response.json({ lessons: c.lessons });
    const r = await fetchImpl(path, init), got = r.ok && (await r.clone().json().catch(() => null))?.lessons;
    if (!isMap(got)) return r;
    if (!get) { const old = read(); put({ at: old?.at || 0, lessons: { ...old?.lessons, ...got } }); } // 只有這幾回的數字，所以不延長時間
    else if (raw() === before) put({ at: now(), lessons: got }); // 等待時別的分頁剛送出紀錄：這份可能是舊的，不存
    return r;
  };
}
