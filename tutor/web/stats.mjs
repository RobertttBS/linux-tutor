// 每堂課的人數和學習排名：瀏覽器這一邊的紀錄和傳送。不碰畫面，所以可以在 Node 裡測試。
// 每個 tutor 的這個檔都要逐字相同。伺服器在 worker/app.mjs。
//
// 人數要讀者先同意才算：同意之前不產生編號、不記也不送。取消或清除裝置時，伺服器上這個編號的紀錄也會刪掉。
// 還沒送出去的紀錄留在這個瀏覽器，下次打開頁面再送。伺服器連不上或額度用完時，不影響閱讀和作答。

/** 人數：{ consent: 'yes' | 'no', id: 隨機編號, seen: { 回: 's' 上過 | 'f' 上完 }, sent: 同 seen, retryAt, posted: 上次送成的時間, forget: [還沒從伺服器刪掉的編號], forgetAt } */
export const COUNT = 'study-count';
/** 排名：{ token, nickname, sent: [送過的回], retryAt } 或 { expired: true } */
export const RANK = 'study-rank';
const MINUTE = 60000, DAY = 24 * 60 * MINUTE;

/** 讀者的選擇。沒答過是 'ask'。舊版沒有先問，所以舊的編號不算同意；舊版勾過「不要算我」（off）的就是不要 */
const consentOf = s => (s.consent === 'yes' || s.consent === 'no' ? s.consent : s.off ? 'no' : 'ask');
/** 不再用這個編號：只留下「要從伺服器刪掉」的清單，和不要的選擇 */
const without = (s, no) => { const forget = [...new Set([...(s.forget || []), ...(s.id ? [s.id] : [])])]; return { ...(no && { consent: 'no' }), ...(forget.length && { forget }) }; };

/** 清除這台裝置的資料。「不要算我」是讀者的選擇，要留著；同意過的，下次重新問。伺服器上的紀錄在下一次打開頁面時刪掉 */
export function wipeStats(ls) {
  let s = null; try { s = JSON.parse(ls.getItem(COUNT)); } catch { /* 壞掉的紀錄 */ }
  const left = without(s || {}, consentOf(s || {}) === 'no');
  ls.removeItem(RANK); ls.removeItem(COUNT);
  if (Object.keys(left).length) ls.setItem(COUNT, JSON.stringify(left));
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
  /** 刪掉伺服器上不再用的編號。沒刪成就留著，下次打開頁面再試。全部刪完回傳 true */
  async function sendForget() {
    const s = get(COUNT);
    if (!s.forget?.length) return true;
    if (waiting({ retryAt: s.forgetAt })) return false;
    for (const visitor of s.forget) {
      try { await call('POST', '/api/stats/forget', { body: { visitor } }); } catch (e) { put(COUNT, { ...get(COUNT), forgetAt: retryAt(e) }); return false; }
      const { forget = [], forgetAt, ...t } = get(COUNT), left = forget.filter(x => x !== visitor), next = { ...t, ...(left.length && { forget: left }) };
      if (Object.keys(next).length) put(COUNT, next); else drop(COUNT);
    }
    return true;
  }
  /** 等伺服器時讀者取消了：這一筆可能比「刪掉」晚到，所以再刪一次 */
  const undo = async id => { const t = get(COUNT); put(COUNT, { ...t, forget: [...new Set([...(t.forget || []), id])], forgetAt: 0 }); await sendForget(); };
  async function flush() {
    await sendForget();
    const s = get(COUNT), lessons = pending(s);
    if (consentOf(s) !== 'yes' || !s.id || !Object.keys(lessons).length || waiting(s)) return;
    try {
      Object.assign(fresh, (await call('POST', '/api/stats', { body: { visitor: s.id, lessons } })).lessons);
      const t = get(COUNT);
      if (t.id === s.id) put(COUNT, { ...t, sent: { ...t.sent, ...lessons }, retryAt: 0, posted: now() }); else await undo(s.id); // 等待時可能已經清除或取消
    } catch (e) { const t = get(COUNT); if (t.id === s.id) put(COUNT, { ...t, retryAt: retryAt(e) }); else await undo(s.id); }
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
      if (consentOf(s) !== 'yes') return;
      // 存不了的瀏覽器記不住編號，每打開一次都會變成新的人，所以不送
      if (old !== 'f' && old !== state && !put(COUNT, { ...s, id: s.id || crypto.randomUUID(), seen: { ...s.seen, [lesson]: state } })) return;
      await flush();
    },
    flush,
    /** 上過之後在別的地方上完（語音課、同步），或答完最後一題就離開的，補成上完 */
    async catchUp() {
      const done = new Set(await finished()), s = get(COUNT), late = Object.keys(s.seen || {}).filter(l => s.seen[l] === 's' && done.has(l));
      if (late.length && consentOf(s) === 'yes') put(COUNT, { ...s, seen: { ...s.seen, ...Object.fromEntries(late.map(l => [l, 'f'])) } });
      await flush();
    },
    /** 'yes' 同意、'no' 不要、'ask' 還沒答過 */
    get consent() { return consentOf(get(COUNT)); },
    /** 能不能記住讀者的選擇。記不住就不問，也不算 */
    get remembers() { const k = `${COUNT}-test`, ok = put(k, 1); drop(k); return ok; },
    /** 同意。舊版留下的編號接著用，才不會算成兩個人；同意之前還沒送的不補。存不了就回傳 false */
    agree() { const s = get(COUNT); if (consentOf(s) === 'yes') return true; const { off, ...rest } = s; return put(COUNT, { ...rest, consent: 'yes', ...(s.id && { seen: s.sent || {} }), retryAt: 0 }); },
    /** 不要，或取消同意。伺服器上的紀錄都刪掉了就回傳 true；還沒刪成，之後打開頁面會再試 */
    async refuse() { put(COUNT, without(get(COUNT), true)); return sendForget(); },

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
