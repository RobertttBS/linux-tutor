// Google Drive 的應用程式資料夾：只看得到自己這個 app 存的檔案，看不到使用者的其他檔案
export class DriveError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

/** 403 可能是權限，也可能是配額。原因寫在 error.errors[0].reason；429 一定是配額 */
const BUSY = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded']);
const reasonOf = r => r.json().then(j => j.error.errors[0].reason, () => '').catch(() => '');

export function createDrive({ token, base = 'https://www.googleapis.com', fetchImpl = (...a) => fetch(...a) }) {
  async function call(path, opts = {}) {
    const r = await fetchImpl(base + path, { ...opts, headers: { ...opts.headers, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) })
      .catch(() => { throw new DriveError('連不到 Google Drive，請檢查網路', 0); });
    if (r.ok) return r;
    if (r.status === 401) throw new DriveError('Google 登入過期了，請再登入一次', 401);
    const reason = r.status === 403 ? await reasonOf(r) : '';
    if (r.status === 429 || BUSY.has(reason)) throw new DriveError('Google Drive 暫時不接受更多請求，請稍後再試', r.status);
    if (reason === 'storageQuotaExceeded') throw new DriveError('你的 Google 雲端空間滿了，清出空間後再同步', 403);
    if (r.status === 403) throw new DriveError('Google 不允許存取。登入時要勾選存取應用程式資料的權限', 403);
    throw new DriveError(`Google Drive 回應 ${r.status}，請稍後再試`, r.status);
  }
  const json = async (...a) => (await call(...a)).json();
  return {
    /** 分得出是不是同一個帳號，並顯示名稱 */
    async account() { const { user } = await json('/drive/v3/about?fields=user(displayName,permissionId)'); return { id: String(user.permissionId), name: String(user.displayName || 'Google 帳號') }; },
    /** 同名的檔案，最早建立的在前面 */
    async list(name) {
      const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name = '${name}' and trashed = false`, orderBy: 'createdTime', fields: 'files(id)', pageSize: '100' });
      return (await json(`/drive/v3/files?${q}`)).files.map(f => f.id);
    },
    async read(id) {
      const text = await (await call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
      try { return JSON.parse(text); } catch { throw new DriveError('雲端的進度檔壞掉了。可以在設定頁刪除雲端進度，再同步一次', 422); }
    },
    async create(name, body) {
      const cut = `tutor-${crypto.randomUUID()}`, part = (type, s) => `--${cut}\r\ncontent-type: ${type}\r\n\r\n${s}\r\n`;
      const data = part('application/json; charset=UTF-8', JSON.stringify({ name, parents: ['appDataFolder'] })) + part('application/json', JSON.stringify(body)) + `--${cut}--`;
      return (await json('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${cut}` }, body: data })).id;
    },
    async update(id, body) { await call(`/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); },
    async remove(id) { await call(`/drive/v3/files/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(e => { if (e.status !== 404) throw e; }); },
  };
}
