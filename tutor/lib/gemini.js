// 用金鑰換短期 token。金鑰只出現在這個檔案送往 Google 的標頭裡。
'use strict';

/** 列出要鎖定的欄位，寫法和官方 SDK（@google/genai）相同。sessionResumption 不鎖，因為續接代碼由瀏覽器帶。 */
function fieldMask(setup) {
  const out = [];
  for (const [k, v] of Object.entries(setup)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) out.push(...Object.keys(v).map(x => `${k}.${x}`));
    else out.push(k);
  }
  return out.join(',');
}

async function mintToken({ cfg, setup, now = Date.now(), fetchImpl = fetch }) {
  const iso = ms => new Date(now + ms).toISOString();
  const res = await fetchImpl(`${cfg.httpBase}/${cfg.apiVersion}/auth_tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
    body: JSON.stringify({ uses: 1, newSessionExpireTime: iso(2 * 60e3), expireTime: iso(30 * 60e3), bidiGenerateContentSetup: setup, fieldMask: fieldMask(setup) }),
    signal: AbortSignal.timeout(15000),
  }).catch(e => {
    console.error(`連不到 Google：${e.cause?.code || e.cause?.message || e.name}`);
    throw Object.assign(new Error('連不到 Google，請檢查網路後再試一次'), { status: 502 });
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.name) {
    const why = (body.error && body.error.message) || `HTTP ${res.status}`;
    const e = new Error(`Google 沒有發 token：${why.split(cfg.key).join('（金鑰）')}${/api key/i.test(why) ? '。請檢查 tutor/.env 的 GEMINI_API_KEY，改好後重新啟動服務' : ''}`);
    e.status = 502; e.googleStatus = res.status; throw e;
  }
  return body.name;
}

const liveUrl = (cfg, token) => `${cfg.wsBase}/ws/google.ai.generativelanguage.${cfg.apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`;

module.exports = { fieldMask, mintToken, liveUrl };
