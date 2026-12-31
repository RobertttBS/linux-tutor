// 每堂課的人數和學習排名。每個 tutor 的這個檔都要逐字相同；網站自己的設定在 site.mjs。
//
//   GET  /api/stats            { lessons: { 回: [上過, 上完] } }，不用登入
//   POST /api/stats            { visitor, lessons: { 回: 's' 上過 | 'f' 上完 } }，不用登入
//   POST /api/stats/forget     { visitor } 刪掉這個編號的紀錄，不用登入
//   POST /api/rank/join        { credential, nickname?, lessons: [上完的回] } → { token, me, top }
//   GET  /api/rank             以下都要 Authorization: Bearer <token>。回傳 { me, top }
//   POST /api/rank/finished    { lessons: [上完的回] }
//   POST /api/rank/nickname    { nickname }
//   POST /api/rank/logout、/api/rank/leave
//
// 上完了哪幾回由瀏覽器回報，伺服器沒辦法證明是真的，只能限制灌水的量。
// 有人刻意大量呼叫時仍可能用光當天的免費額度，這時人數和排名暫停，教材頁不受影響。

const DAY = 864e5;
/** 每天的上限（UTC 換日）。免費方案每天能寫 10 萬列，整個 Cloudflare 帳號合起來算，所以整個網站的上限要除以 sites（這個帳號有幾個網站用這個功能）。
 *  全部網站都用滿時，把之後的刪除分攤進來，平均每天不超過 9 萬列。
 *  讀取每天免費 500 萬列。每個請求最多讀幾十列：先扣額度，才查送來的那幾回；排名見 view() */
export const limits = sites => ({
  ipVisitors: 60, // 同一個網路一天最多幾個新的瀏覽器。教室常共用一個 IP，不能太小
  ipEvents: 600, // 同一個網路一天最多送幾筆。「上過」算 1，「上完」算 2（最多要寫兩次），重送也算
  siteEvents: Math.floor(6000 / sites),
  playerActs: 10, // 一個帳號一天最多加入、登入、改暱稱幾次
  playerFinishes: 300,
  siteActs: Math.floor(1000 / sites),
  siteFinishes: Math.floor(3000 / sites),
  boardReads: Math.floor(500000 / sites), // 重算名次一天最多讀幾列。人越多，隔越久才重算
  boardEvery: 60000 * sites, // 人少時也至少隔這麼久，因為每次重算要寫兩列
  body: 16384,
  top: 10,
  devices: 5,
  sessionDays: 180,
});

class Refuse extends Error { constructor(status, message, code, headers) { super(message); Object.assign(this, { status, code, headers }); } }

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const hash = async s => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));

/** IPv6 一個人通常有整段 /64，所以只看前四組 */
export function network(ip) {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('::'), head = a.split(':').filter(Boolean), tail = b === undefined ? [] : b.split(':').filter(Boolean);
  return [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail].slice(0, 4).map(x => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':');
}

/** 2 到 16 個字。只收文字、數字、空格、底線和連字號，所以放不進網址、email 和看不見的控制字元 */
export function cleanNickname(raw) {
  if (typeof raw !== 'string') throw new Refuse(400, '暱稱要是文字。', 'nickname');
  const s = raw.normalize('NFC').replace(/ +/g, ' ').trim(), n = [...s].length;
  if (n < 2 || n > 16) throw new Refuse(400, '暱稱要 2 到 16 個字。', 'nickname');
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M} _-]*$/u.test(s) || /\p{M}{3}|\p{Default_Ignorable_Code_Point}/u.test(s)) // 後面那種看不見，會變成空白的名字
    throw new Refuse(400, '暱稱只能用文字、數字、空格、底線和連字號。', 'nickname');
  return s;
}
const nickKey = s => s.normalize('NFKC').toLowerCase().replace(/[ _-]/g, '');

export function createApp({ SITE, CLIENT_ID, LESSONS, SITES }, { fetchImpl = (...a) => fetch(...a), now = () => Date.now() } = {}) {
  // 漏掉時不能當成 1：每個網站都用整份額度，合起來會超過免費上限。在這裡停下，部署就不會成功
  if (!Number.isInteger(SITES) || SITES < 1) throw new Error('worker/site.mjs 沒有 SITES（這個帳號有幾個網站用這個功能）');
  const known = new Set(LESSONS), LIMIT = limits(SITES);
  // 下面三個只是同一台機器上的暫存，不見了就重讀
  let keys = { at: -Infinity, until: 0, list: [] }, countsCache = null, salt = null;

  const today = () => new Date(now()).toISOString().slice(0, 10);
  const full = message => { const s = Math.ceil((Date.parse(today()) + DAY - now()) / 1000); return new Refuse(429, message, 'quota', { 'retry-after': String(s) }); };
  const db = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);

  /** 今天的用量各加 n，任何一項超過上限就拒絕。list：[[key, n, max]]。先讀再寫，被擋下的請求才不會也用掉寫入額度 */
  async function take(env, message, list) {
    const day = today(), { results } = await db(env, 'SELECT key, n FROM quota WHERE day = ?1 AND key IN (SELECT value FROM json_each(?2))', day, JSON.stringify(list.map(x => x[0]))).all();
    const used = new Map(results.map(r => [r.key, r.n]));
    if (list.some(([key, n, max]) => (used.get(key) || 0) + n > max)) throw full(message);
    const done = await env.DB.batch(list.map(([key, n, max]) => db(env, 'INSERT INTO quota (day, key, n) VALUES (?1, ?2, ?3) ON CONFLICT (day, key) DO UPDATE SET n = n + excluded.n WHERE n + excluded.n <= ?4 RETURNING n', day, key, n, max)));
    if (done.some(r => !r.results.length)) throw full(message); // 同時有別的請求剛好用完
  }
  /** IP 不存。換成當天有效的代碼，隨機值刪掉之後就換算不回來 */
  async function ipKey(env, req) {
    const day = today();
    if (salt?.day !== day) {
      const n = crypto.getRandomValues(new Uint32Array(2));
      const made = await db(env, 'INSERT INTO quota (day, key, n) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING RETURNING n', day, 'salt', (n[0] % 2 ** 20) * 2 ** 32 + n[1]).first();
      if (made) await cleanUp(env); // 平常由每天的排程刪，這裡再保險一次。一天只做一次，因為要讀全部的登入
      salt = { day, n: (await db(env, 'SELECT n FROM quota WHERE day = ?1 AND key = ?2', day, 'salt').first()).n };
    }
    return (await hash(`${salt.n}:${SITE}:${network(req.headers.get('cf-connecting-ip') || '')}`)).slice(0, 22);
  }
  const cleanUp = env => env.DB.batch([db(env, 'DELETE FROM quota WHERE day < ?1', today()), db(env, 'DELETE FROM sessions WHERE expires < ?1', now())]);

  /* ---- 每堂課的人數 ---- */
  async function allCounts(env) {
    if (!countsCache || now() - countsCache.at > 60000) {
      const { results } = await db(env, 'SELECT lesson, started, finished FROM counts WHERE site = ?1', SITE).all();
      countsCache = { at: now(), lessons: Object.fromEntries(results.filter(r => known.has(r.lesson)).map(r => [r.lesson, [r.started, r.finished]])) };
    }
    return countsCache.lessons;
  }
  const checkVisitor = v => { if (typeof v !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)) throw new Refuse(400, '編號的格式不對。'); };
  /** 讀者取消同意或清除裝置。人數是加總，看不出是誰，所以不扣 */
  async function forget(env, { visitor }) { checkVisitor(visitor); await db(env, 'DELETE FROM visits WHERE site = ?1 AND visitor = ?2', SITE, visitor).run(); }
  async function record(env, req, { visitor, lessons }) {
    checkVisitor(visitor);
    if (!lessons || typeof lessons !== 'object' || Array.isArray(lessons) || Object.values(lessons).some(s => !['s', 'f'].includes(s))) throw new Refuse(400, '紀錄的格式不對。');
    const want = Object.entries(lessons).filter(([id]) => known.has(id)); // 改名或拿掉的回直接略過，不要卡住其他紀錄
    if (!want.length) return { lessons: {} };
    // 先扣額度再查，重送舊紀錄也算，不然不用登入就能一直讀資料庫
    const ids = JSON.stringify(want.map(([id]) => id)), n = want.reduce((sum, [, s]) => sum + (s === 'f' ? 2 : 1), 0), ip = await ipKey(env, req);
    const seen = await db(env, 'SELECT 1 AS x FROM visits WHERE site = ?1 AND visitor = ?2 LIMIT 1', SITE, visitor).first();
    await take(env, '今天的紀錄太多了，明天再送。', [...(seen ? [] : [[`new:${ip}`, 1, LIMIT.ipVisitors]]), [`ip:${ip}`, n, LIMIT.ipEvents], [`events:${SITE}`, n, LIMIT.siteEvents]]);
    const old = new Map((await db(env, 'SELECT lesson, done FROM visits WHERE site = ?1 AND visitor = ?2 AND lesson IN (SELECT value FROM json_each(?3))', SITE, visitor, ids).all()).results.map(r => [r.lesson, r.done]));
    const start = want.map(([id]) => id).filter(id => !old.has(id)), finish = want.filter(([id, s]) => s === 'f' && !old.get(id)).map(([id]) => id);
    if (start.length + finish.length) {
      // 同一批是一個 transaction。人數只在 visits 真的有變時才加，兩個分頁同時送也不會多算
      const args = list => [SITE, visitor, JSON.stringify(list)];
      await env.DB.batch([
        db(env, `INSERT INTO counts (site, lesson, started, finished) SELECT ?1, j.value, 1, 0 FROM json_each(?3) j
          WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.site = ?1 AND v.visitor = ?2 AND v.lesson = j.value)
          ON CONFLICT (site, lesson) DO UPDATE SET started = started + 1`, ...args(start)),
        db(env, 'INSERT OR IGNORE INTO visits (site, visitor, lesson) SELECT ?1, ?2, value FROM json_each(?3)', ...args(start)),
        db(env, `UPDATE counts SET finished = finished + 1 WHERE site = ?1 AND lesson IN
          (SELECT v.lesson FROM json_each(?3) j JOIN visits v ON v.site = ?1 AND v.visitor = ?2 AND v.lesson = j.value WHERE v.done = 0)`, ...args(finish)),
        db(env, 'UPDATE visits SET done = 1 WHERE site = ?1 AND visitor = ?2 AND done = 0 AND lesson IN (SELECT value FROM json_each(?3))', ...args(finish)),
      ]);
    }
    const { results } = await db(env, 'SELECT lesson, started, finished FROM counts WHERE site = ?1 AND lesson IN (SELECT value FROM json_each(?2))', SITE, ids).all();
    const fresh = Object.fromEntries(results.map(r => [r.lesson, [r.started, r.finished]]));
    if (countsCache) Object.assign(countsCache.lessons, fresh); // 只補這幾回，不整份重讀
    return { lessons: Object.fromEntries(want.map(([id]) => [id, fresh[id] || [0, 0]])) };
  }

  /* ---- 排名 ---- */
  /** Google 的公鑰會換，所以照它說的時間暫存。看到不認得的代號時重抓，但一分鐘最多一次 */
  async function googleKey(kid) {
    const hit = () => keys.list.find(k => k.kid === kid);
    if ((now() < keys.until && hit()) || (now() - keys.at < 60000 && !keys.down)) return hit();
    if (keys.down && now() - keys.at < 60000) throw new Error('Google 公鑰剛才拿不到');
    const r = await fetchImpl('https://www.googleapis.com/oauth2/v3/certs').catch(() => null);
    if (!r?.ok) { keys = { ...keys, at: now(), down: true }; throw new Error(`Google 公鑰 ${r?.status ?? '連不上'}`); } // 等一分鐘再抓，不要每次登入都去試
    const age = Number(r.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]) || 300;
    keys = { at: now(), until: now() + age * 1000, list: (await r.json()).keys };
    return hit();
  }
  /** 驗過簽章才相信是誰。瀏覽器自己說的帳號一律不算 */
  async function whoIs(credential) {
    const bad = new Refuse(401, 'Google 登入沒有通過，請再試一次。', 'credential');
    const parts = typeof credential === 'string' ? credential.split('.') : [];
    if (parts.length !== 3) throw bad;
    let head, body, sig;
    try { [head, body] = parts.slice(0, 2).map(p => JSON.parse(new TextDecoder().decode(unb64(p)))); sig = unb64(parts[2]); } catch { throw bad; }
    if (head?.alg !== 'RS256' || typeof head.kid !== 'string') throw bad;
    const jwk = await googleKey(head.kid);
    if (!jwk) throw bad;
    const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, alg, false, ['verify']);
    if (!await crypto.subtle.verify(alg, key, sig, enc.encode(`${parts[0]}.${parts[1]}`))) throw bad;
    const s = now() / 1000;
    if (body.aud !== CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(body.iss) || !(body.exp > s) || !(body.iat < s + 300) || !/^\d{5,64}$/.test(body.sub)) throw bad;
    return hash(`${SITE}:google:${body.sub}`); // 憑證裡的 email 和姓名到這裡就丟掉
  }
  async function signedIn(env, req, { blocked = false } = {}) {
    const token = req.headers.get('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1], p = token && await db(env,
      'SELECT p.* FROM sessions s JOIN players p ON p.site = s.site AND p.id = s.player WHERE s.token = ?1 AND s.site = ?2 AND s.expires > ?3', await hash(token), SITE, now()).first();
    if (!p) throw new Refuse(401, '排名的登入過期了，請重新登入。', 'session');
    if (p.blocked && !blocked) throw new Refuse(403, '這個帳號不能參加排名。', 'blocked');
    return { ...p, token };
  }
  const player = (env, id) => db(env, 'SELECT * FROM players WHERE site = ?1 AND id = ?2', SITE, id).first();

  const checkLessons = l => { if (!Array.isArray(l) || l.some(x => typeof x !== 'string')) throw new Refuse(400, '紀錄的格式不對。'); };
  /** 記下新上完的回。清掉作答不會扣回來。先扣額度再查；剛登入的（joined）會送全部的回，登入另有次數上限，所以先查，只扣新的 */
  async function credit(env, id, lessons, joined) {
    const sent = [...new Set(lessons)].filter(l => known.has(l)); if (!sent.length) return;
    const charge = n => take(env, '今天送出的紀錄太多了，明天再送。', [[`fin:${id}`, n, LIMIT.playerFinishes], [`fins:${SITE}`, n, LIMIT.siteFinishes]]);
    if (!joined) await charge(sent.length);
    const old = new Set((await db(env, 'SELECT lesson FROM finishes WHERE site = ?1 AND player = ?2 AND lesson IN (SELECT value FROM json_each(?3))', SITE, id, JSON.stringify(sent)).all()).results.map(r => r.lesson));
    const add = sent.filter(l => !old.has(l));
    if (!add.length) return;
    if (joined) await charge(add.length);
    await env.DB.batch([
      db(env, 'INSERT OR IGNORE INTO finishes (site, player, lesson) SELECT ?1, ?2, value FROM json_each(?3) WHERE EXISTS (SELECT 1 FROM players WHERE site = ?1 AND id = ?2)', SITE, id, JSON.stringify(add)), // 可能剛在別的裝置退出
      db(env, 'UPDATE players SET finished = (SELECT COUNT(*) FROM finishes WHERE site = ?1 AND player = ?2), reached = ?3 WHERE site = ?1 AND id = ?2', SITE, id, now()),
    ]);
  }
  /** 各種「上完幾堂」各有幾人，全部機器共用一份。讀全部玩家才算得出來，所以隔一段時間才重算，人越多隔越久，一天的讀取量才有上限 */
  async function board(env) {
    const row = await db(env, 'SELECT at, body FROM boards WHERE site = ?1', SITE).first(), old = row ? JSON.parse(row.body) : {};
    const players = Object.values(old).reduce((x, n) => x + n, 0);
    if (row && now() - row.at < Math.max(LIMIT.boardEvery, players * DAY / LIMIT.boardReads)) return old;
    // 同時有好幾個請求時，只有搶到的那一個重算，其他的先用舊的
    const mine = await db(env, "INSERT INTO boards (site, at, body) VALUES (?1, ?2, '{}') ON CONFLICT (site) DO UPDATE SET at = excluded.at WHERE at = ?3 RETURNING site", SITE, now(), row?.at ?? -1).first();
    if (!mine) return old;
    const { results } = await db(env, 'SELECT finished, COUNT(*) AS n FROM players WHERE site = ?1 AND blocked = 0 GROUP BY finished', SITE).all();
    const fresh = Object.fromEntries(results.map(r => [r.finished, r.n]));
    await db(env, 'UPDATE boards SET body = ?2 WHERE site = ?1', SITE, JSON.stringify(fresh)).run();
    return fresh;
  }
  /** 上完的回數多的在前；同分同名次，名單上先到的排前面。前幾名走索引，永遠是最新的；後面的名次和總人數可能晚一點 */
  async function view(env, id) {
    const me = await player(env, id), scores = Object.entries(await board(env)).map(([k, n]) => [Number(k), n]);
    const { results: top } = await db(env, 'SELECT id, nickname, finished FROM players WHERE site = ?1 AND blocked = 0 AND finished > 0 ORDER BY finished DESC, reached LIMIT ?2', SITE, LIMIT.top).all();
    if (!me) throw new Refuse(401, '排名的登入過期了，請重新登入。', 'session'); // 剛在別的裝置退出
    const inTop = n => { const i = top.findIndex(p => p.finished === n); return i < 0 ? 0 : i + 1; };
    const above = top.length < LIMIT.top ? 0 : scores.reduce((x, [k, n]) => x + (k > me.finished ? n : 0), 0); // 名單沒滿，表示有分數的都在上面了
    const rank = inTop(me.finished) || Math.max(top.length, above) + 1;
    return { me: { nickname: me.nickname, finished: me.finished, rank, total: Math.max(scores.reduce((x, [, n]) => x + n, 0), top.length, rank) },
      top: top.map(p => ({ nickname: p.nickname, finished: p.finished, rank: inTop(p.finished), ...(p.id === id && { me: true }) })) };
  }
  const TAKEN = () => new Refuse(409, '這個暱稱有人用了，換一個試試。', 'taken');
  /** 暱稱重複先擋，不算次數，免得有人一直試就用光大家的額度 */
  async function act(env, id, nick) {
    if (nick && await db(env, 'SELECT 1 AS x FROM players WHERE site = ?1 AND nick_key = ?2 AND id <> ?3', SITE, nickKey(nick), id).first()) throw TAKEN();
    await take(env, '今天次數太多了，明天再試。', [[`act:${id}`, 1, LIMIT.playerActs], [`acts:${SITE}`, 1, LIMIT.siteActs]]);
  }

  async function join(env, { credential, nickname, lessons = [] }) {
    checkLessons(lessons); // 先看完格式，才不會名字上去了卻回錯誤
    if (nickname != null && typeof nickname !== 'string') throw new Refuse(400, '暱稱要是文字。', 'nickname');
    const id = await whoIs(credential), had = await player(env, id);
    if (had?.blocked) throw new Refuse(403, '這個帳號不能參加排名。', 'blocked');
    if (!had && !nickname?.trim()) throw new Refuse(409, '這個帳號還沒加入過，請先取一個暱稱。', 'need_nickname');
    const nick = had ? had.nickname : cleanNickname(nickname);
    await act(env, id, had ? null : nick);
    if (!had) {
      const r = await db(env, 'INSERT INTO players (site, id, nickname, nick_key, reached) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING RETURNING id', SITE, id, nick, nickKey(nick), now()).first();
      if (!r && !await player(env, id)) throw TAKEN();
    }
    const token = b64(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.batch([
      db(env, 'INSERT INTO sessions (token, site, player, expires) VALUES (?1, ?2, ?3, ?4)', await hash(token), SITE, id, now() + LIMIT.sessionDays * DAY),
      db(env, 'DELETE FROM sessions WHERE site = ?1 AND player = ?2 AND token NOT IN (SELECT token FROM sessions WHERE site = ?1 AND player = ?2 ORDER BY expires DESC LIMIT ?3)', SITE, id, LIMIT.devices),
    ]);
    let later = false;
    try { await credit(env, id, lessons, true); } catch (e) { if (e.code !== 'quota') throw e; later = true; } // 已經登入了，紀錄明天再補
    return { token, ...await view(env, id), ...(later && { later }) };
  }
  async function rename(env, p, { nickname }) {
    const nick = cleanNickname(nickname);
    await act(env, p.id, nick);
    if (!await db(env, 'UPDATE OR IGNORE players SET nickname = ?3, nick_key = ?4 WHERE site = ?1 AND id = ?2 RETURNING id', SITE, p.id, nick, nickKey(nick)).first()) throw TAKEN();
  }
  async function leave(env, p) {
    // 被停用的人只留雜湊和停用的記號，不然退出再加入就繞過了
    await env.DB.batch(['DELETE FROM sessions WHERE site = ?1 AND player = ?2', 'DELETE FROM finishes WHERE site = ?1 AND player = ?2',
      p.blocked ? "UPDATE players SET nickname = '', nick_key = id, finished = 0, reached = 0 WHERE site = ?1 AND id = ?2" : 'DELETE FROM players WHERE site = ?1 AND id = ?2'].map(sql => db(env, sql, SITE, p.id)));
  }

  /* ---- 收發 ---- */
  const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", ...headers } });
  /** 只收自己網站送來的 JSON，別的網站不能借讀者的瀏覽器來送 */
  async function read(req, url) {
    if (req.headers.get('origin') !== url.origin || !/^application\/json\b/.test(req.headers.get('content-type') || '')) throw new Refuse(403, '只接受這個網站送來的資料。');
    if (Number(req.headers.get('content-length')) > LIMIT.body) throw new Refuse(413, '資料太大。');
    const text = await req.text();
    if (text.length > LIMIT.body) throw new Refuse(413, '資料太大。');
    let body; try { body = JSON.parse(text); } catch { /* 下面一起擋 */ }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refuse(400, '看不懂送來的資料。');
    return body;
  }
  const ROUTES = {
    'GET /api/stats': async env => reply({ lessons: await allCounts(env) }, 200, { 'cache-control': 'public, max-age=300' }),
    'POST /api/stats': async (env, req, url) => reply(await record(env, req, await read(req, url))),
    'POST /api/stats/forget': async (env, req, url) => { await forget(env, await read(req, url)); return reply({}); },
    'POST /api/rank/join': async (env, req, url) => reply(await join(env, await read(req, url))),
    'GET /api/rank': async (env, req) => reply(await view(env, (await signedIn(env, req)).id)),
    'POST /api/rank/finished': async (env, req, url) => { const body = await read(req, url), p = await signedIn(env, req); checkLessons(body.lessons); await credit(env, p.id, body.lessons); return reply(await view(env, p.id)); },
    'POST /api/rank/nickname': async (env, req, url) => { const body = await read(req, url), p = await signedIn(env, req); await rename(env, p, body); return reply(await view(env, p.id)); },
    'POST /api/rank/logout': async (env, req, url) => { await read(req, url); const p = await signedIn(env, req, { blocked: true }); await db(env, 'DELETE FROM sessions WHERE token = ?1', await hash(p.token)).run(); return reply({}); },
    'POST /api/rank/leave': async (env, req, url) => { await read(req, url); await leave(env, await signedIn(env, req, { blocked: true })); return reply({}); },
  };

  return {
    /** 每天換日後由排程呼叫（wrangler.jsonc 的 triggers） */
    async scheduled(event, env) { await cleanUp(env); },
    async fetch(req, env) {
      const url = new URL(req.url);
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req); // 找不到的檔案：回網站自己的 404 頁
      try {
        const route = `${req.method} ${url.pathname}`;
        if (!Object.hasOwn(ROUTES, route)) throw new Refuse(404, '沒有這個功能。');
        if (env.RATE && !(await env.RATE.limit({ key: network(req.headers.get('cf-connecting-ip') || '') })).success) throw new Refuse(429, '太頻繁了，請等一分鐘。', 'busy', { 'retry-after': '60' });
        return await ROUTES[route](env, req, url);
      } catch (e) {
        if (e instanceof Refuse) return reply({ error: e.message, code: e.code }, e.status, e.headers);
        console.error('stats', e?.message); // 不印請求內容
        return reply({ error: '統計暫時不能用，請稍後再試。', code: 'down' }, 503, { 'retry-after': '900' });
      }
    },
  };
}
