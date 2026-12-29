// 每堂課的人數和學習排名：瀏覽器這一邊的紀錄和傳送。不碰畫面，所以可以在 Node 裡測試。
// zephyr-tutor 和 linux-tutor 共用這個檔，兩邊要逐字相同。伺服器在 worker/app.mjs。
//
// 還沒送出去的紀錄留在這個瀏覽器，下次打開頁面再送。伺服器連不上或額度用完時，不影響閱讀和作答。

/** 人數：{ id: 隨機編號, seen: { 回: 's' 上過 | 'f' 上完 }, sent: 同 seen, retryAt, posted: 上次送成的時間, off: 不要算我 } */
export const COUNT = 'study-count';
/** 排名：{ token, nickname, sent: [送過的回], retryAt } 或 { expired: true } */
export const RANK = 'study-rank';
const MINUTE = 60000, DAY = 24 * 60 * MINUTE;

/** 清除這台裝置的資料。「不要算我」是讀者的選擇，要留著 */
export function wipeStats(ls) {
  let off = false; try { off = !!JSON.parse(ls.getItem(COUNT)).off; } catch { /* 沒有紀錄 */ }
  ls.removeItem(RANK); ls.removeItem(COUNT);
  if (off) ls.setItem(COUNT, JSON.stringify({ off: true }));
}

export function createStats({ ls, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), finished = async () => [] }) {
  const get = k => { try { const v = JSON.parse(ls.getItem(k)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const put = (k, v) => { try { ls.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const drop = k => { try { ls.removeItem(k); } catch { /* 不准存 */ } };

  async function call(method, path, { body, token, cache } = {}) {
    const fail = (message, code, wait) => Object.assign(new Error(message), { code, wait });
    const r = await fetchImpl(path, { method, ...(cache && { cache }), headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000) })
      .catch(() => { throw fail('連不上統計的伺服器。請檢查網路，稍後再試。', 'down'); });
    const j = await r.json().catch(() => null); // 額度用完時，Cloudflare 回的不是 JSON
    if (r.ok && j) return j;
    throw fail(j?.error || '統計暫時不能用，請稍後再試。', j?.code || 'down', Number(r.headers.get('retry-after')) * 1000);
  }
  /** 失敗後多久再送：照伺服器說的，沒說就 15 分鐘，最多一天 */
  const retryAt = e => now() + Math.min(DAY, Math.max(MINUTE, e.wait || 15 * MINUTE));
  const waiting = s => s.retryAt > now() && s.retryAt <= now() + DAY; // 更晚的是時鐘調錯過，不理它

  /* ---- 每堂課的人數 ---- */
  let base = null;
  const fresh = {}; // 自己剛送出去之後的新數字
  const pending = s => Object.fromEntries(Object.entries(s.seen || {}).filter(([l, v]) => s.sent?.[l] !== 'f' && s.sent?.[l] !== v));
  async function flush() {
    const s = get(COUNT), lessons = pending(s);
    if (s.off || !Object.keys(lessons).length || waiting(s)) return;
    try {
      Object.assign(fresh, (await call('POST', '/api/stats', { body: { visitor: s.id, lessons } })).lessons);
      const t = get(COUNT);
      if (t.id === s.id) put(COUNT, { ...t, sent: { ...t.sent, ...lessons }, retryAt: 0, posted: now() }); // 等待時可能已經清除或選了不要算
    } catch (e) { const t = get(COUNT); if (t.id === s.id) put(COUNT, { ...t, retryAt: retryAt(e) }); }
  }

  /* ---- 排名 ---- */
  // 等伺服器時，讀者可能已經清除、退出，或在別的分頁重新登入。登入換過就不寫，舊的結果不能蓋掉新的
  const update = (token, v) => { const s = get(RANK); if (token && s.token === token) put(RANK, v.expired ? v : { ...s, ...v }); };
  const lost = token => e => { if (e.code === 'session') update(token, { expired: true }); throw e; };

  return {
    /** 每一回的 [上過, 上完]。伺服器連不上時是 null */
    async counts() {
      // 瀏覽器會暫存 5 分鐘。自己剛送過的話要拿新的，不然剛出現的數字會不見
      base ??= call('GET', '/api/stats', { cache: Math.abs(now() - (get(COUNT).posted || 0)) < 6 * MINUTE ? 'reload' : undefined }).then(r => r.lessons, () => null);
      const b = await base;
      return b && { ...b, ...fresh };
    },
    /** state：'s' 上過、'f' 上完。上完之後清掉作答，也不會退回來 */
    async mark(lesson, state) {
      const s = get(COUNT), old = s.seen?.[lesson];
      if (s.off) return;
      // 存不了的瀏覽器記不住編號，每打開一次都會變成新的人，所以不送
      if (old !== 'f' && old !== state && !put(COUNT, { ...s, id: s.id || crypto.randomUUID(), seen: { ...s.seen, [lesson]: state } })) return;
      await flush();
    },
    flush,
    /** 上過之後在別的地方上完（語音課、同步），或答完最後一題就離開的，補成上完 */
    async catchUp() {
      const done = new Set(await finished()), s = get(COUNT), late = Object.keys(s.seen || {}).filter(l => s.seen[l] === 's' && done.has(l));
      if (late.length && !s.off) put(COUNT, { ...s, seen: { ...s.seen, ...Object.fromEntries(late.map(l => [l, 'f'])) } });
      await flush();
    },
    get off() { return !!get(COUNT).off; },
    set off(on) { put(COUNT, { ...get(COUNT), off: !!on }); }, // 編號留著，改變主意時才不會算成兩個人

    /** 'in' 已加入、'expired' 要重新登入、'out' 沒加入 */
    get member() { const s = get(RANK); return s.token ? 'in' : s.expired ? 'expired' : 'out'; },
    get nickname() { return get(RANK).nickname || ''; },
    /** 送出新上完的回，回傳 { me: { nickname, finished, rank, total }, top: [...] } */
    async rank() {
      let v; const s = get(RANK), token = s.token, add = (await finished()).filter(l => !s.sent?.includes(l));
      if (!token) return null;
      if (add.length && !waiting(s)) {
        try { v = await call('POST', '/api/rank/finished', { token, body: { lessons: add } }); update(token, { sent: [...(s.sent || []), ...add], retryAt: 0 }); } catch (e) {
          if (e.code !== 'quota') lost(token)(e);
          update(token, { retryAt: retryAt(e) }); // 今天送太多了，還是看得到目前的名次
        }
      }
      v ??= await call('GET', '/api/rank', { token }).catch(lost(token));
      update(token, { nickname: v.me.nickname });
      return v;
    },
    /** credential 是 Google 登入給的憑證，只送這一次，不存 */
    async join(credential, nickname) {
      if (!put(RANK, get(RANK))) throw new Error('這個瀏覽器不能存資料，記不住排名的登入，所以沒有加入。'); // 先試，不然名字上去了卻沒辦法退出
      const lessons = await finished(), { token, ...v } = await call('POST', '/api/rank/join', { body: { credential, nickname, lessons } });
      put(RANK, { token, nickname: v.me.nickname, sent: v.later ? [] : lessons, retryAt: v.later ? now() + 60 * MINUTE : 0 });
      return v;
    },
    async rename(nickname) { const { token } = get(RANK), v = await call('POST', '/api/rank/nickname', { token, body: { nickname } }).catch(lost(token)); update(token, { nickname: v.me.nickname }); return v; },
    /** 只登出這台裝置，名次留著 */
    async logout() { const { token } = get(RANK); drop(RANK); await call('POST', '/api/rank/logout', { token, body: {} }).catch(() => {}); },
    /** 刪掉伺服器上的暱稱和紀錄。沒刪成就不能說已經退出 */
    async leave() { const { token } = get(RANK); await call('POST', '/api/rank/leave', { token, body: {} }).catch(lost(token)); if (get(RANK).token === token) drop(RANK); },
  };
}

/* ---- 顯示的文字 ---- */
export const countText = ([started, finished] = [0, 0]) => (started ? `${started} 人上過${finished ? `，${finished} 人上完` : ''}` : '');
export const rankText = ({ finished, rank, total }) => (!finished ? `你還沒上完任何一堂。目前有 ${total} 人參加。`
  : total < 2 ? `你上完 ${finished} 堂。目前只有你參加。` : `你上完 ${finished} 堂，排第 ${rank} 名，共 ${total} 人。`);
