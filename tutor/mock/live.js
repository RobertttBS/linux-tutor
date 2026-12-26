// 假的 Gemini：發 token、收 WebSocket、照規則走完一堂課。
// 給測試和 node tutor/server.js --mock 使用，不會連到 Google，也沒有真的語音。
'use strict';
const http = require('http');
const crypto = require('crypto');

function encode(text) {
  const p = Buffer.from(text), n = p.length;
  const h = n < 126 ? Buffer.from([0x82, n]) : n < 65536 ? Buffer.from([0x82, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x82, 127, 0, 0, 0, 0]), Buffer.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])]);
  return Buffer.concat([h, p]); // Google 用二進位框送 JSON，這裡照做
}

function wire(socket, onText, onClose) {
  let buf = Buffer.alloc(0);
  const done = () => { if (!socket.closed_) { socket.closed_ = true; onClose(); } };
  socket.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15; let n = buf[1] & 127, o = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10; }
      if (buf.length < o + 4 + n) return;
      const mask = buf.subarray(o, o + 4), data = Buffer.from(buf.subarray(o + 4, o + 4 + n)).map((b, i) => b ^ mask[i & 3]);
      buf = buf.subarray(o + 4 + n);
      if (op === 8) { socket.end(Buffer.from([0x88, 0])); return done(); }
      if (op === 1 || op === 2) onText(data.toString('utf8'));
    }
  });
  socket.on('close', done); socket.on('error', done);
  return {
    send: o => { if (!socket.closed_) socket.write(encode(JSON.stringify(o))); },
    close: (code, reason = '') => { const r = Buffer.from(reason); socket.end(Buffer.concat([Buffer.from([0x88, 2 + r.length, code >> 8, code & 255]), r])); },
  };
}

const SILENCE = Buffer.alloc(2400 * 2).toString('base64'); // 0.1 秒

/** opts.rejectOptional：模擬 Google 不接受選用設定（token 階段回 400）；opts.rejectSetup：模擬連線階段拒絕 */
async function startMock(opts = {}) {
  const tokens = new Map(), log = { mints: [], conns: [] };
  let handles = 0;

  const server = http.createServer((req, res) => {
    let s = ''; req.on('data', d => { s += d; });
    req.on('end', () => {
      // 網站版由瀏覽器直接呼叫，Google 也允許跨網域（2026-12-26 實測預檢）
      const cors = { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-headers': 'content-type,x-goog-api-key' };
      const j = (c, b) => { res.writeHead(c, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(b)); };
      if (req.method === 'OPTIONS') return j(200, {});
      if (req.method !== 'POST' || req.url !== '/v1beta/auth_tokens') return j(404, {});
      const body = JSON.parse(s);
      log.mints.push({ key: req.headers['x-goog-api-key'], body });
      if (opts.badKey) return j(400, { error: { message: `API key not valid: ${req.headers['x-goog-api-key']}` } });
      if (opts.rejectOptional && body.bidiGenerateContentSetup.realtimeInputConfig) return j(400, { error: { message: 'unsupported field' } });
      const name = `auth_tokens/${crypto.randomUUID()}`;
      tokens.set(name, body); j(200, { name });
    });
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x'), tok = tokens.get(url.searchParams.get('access_token'));
    if (!tok || !url.pathname.endsWith('.v1beta.GenerativeService.BidiGenerateContentConstrained')) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const locked = tok.bidiGenerateContentSetup, si = locked.systemInstruction.parts[0].text;
    const c = { received: [], setup: null, locked, closed: false };
    log.conns.push(c);
    const ws = wire(socket, t => receive(JSON.parse(t)), () => { c.closed = true; });
    c.send = ws.send; c.close = ws.close;

    let q = (si.match(/畫面上有一題 (\S+) 在等/) || [])[1] || null, n = 0;
    const speak = text => ws.send({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: SILENCE } }] }, outputTranscription: { text } } });
    const turn = () => ws.send({ serverContent: { turnComplete: true } });
    const call = (name, args = {}) => ws.send({ toolCall: { functionCalls: [{ id: `fc-${++n}`, name, args }] } });
    c.speak = speak; c.turn = turn; c.call = call;

    // 這一節結束：先讓使用者發問，他同意才往下
    let fin = null;
    const wrap = end => { fin = end ? 'end_session' : 'next_section'; speak(end ? '還有沒有想問的問題？沒有的話就結束。' : '還有沒有想問的問題？沒問題的話可以按「進入下一節」，或跟我說要進下一節。'); turn(); };
    const follow = r => {
      if (r.kind === 'probe') {
        // 有動畫就先停在第 2 步再講，否則標前兩行程式碼。連續標兩處時，前一處會馬上被蓋掉
        const am = si.match(/〔(\d+)〕\n【動畫】[^\n]*（共 (\d+) 步）/);
        const pm = !am && si.match(/〔(\d+)〕\n【程式碼】[^\n]*\n(?:…[^\n]*\n)*(\d+):/);
        if (am) call('point_at', { block: Number(am[1]), step: Math.min(2, Number(am[2])) });
        if (pm) call('point_at', { block: Number(pm[1]), from: Number(pm[2]), to: Number(pm[2]) + 1 });
        speak('（示範）我依你的想法講這一節的重點。真的上課時，這裡會用講的解釋這一節的重點，並接著你剛才的想法往下說。講完了，來確認一下。');
        return call('show_question', { kind: 'confirm' });
      }
      if (r.correct || r.answer) { speak(r.correct ? '（示範）對，你抓到重點了。' : `（示範）答案是 ${r.answer.key}，這一節先記成待複習。`); return wrap(/end_session/.test(r.directive)); }
      speak('（示範）這是常見的想法。真的上課時，這裡會先說明這個選項為什麼不對，再換一個角度，用比喻和實際數字把同一個觀念重新講一次。講完了，再試一題。'); call('show_question', { kind: 'confirm' });
    };
    const hear = text => {
      const m = text.match(/判定結果：(\{.*\})$/s);
      if (m) return follow(JSON.parse(m[1]));
      if (/^【畫面】/.test(text)) {
        const kind = (si.match(/目前進度：[^\n]*kind=(probe|confirm)/) || [])[1];
        speak('（示範）我們開始這一節。');
        return kind ? call('show_question', { kind }) : /目前進度：[^\n]*end_session/.test(si) ? wrap(true) : /目前進度：[^\n]*next_section/.test(si) ? wrap(false) : turn();
      }
      if (/停|記錄|先到這|save|wrap/i.test(text)) { speak('（示範）好，今天先到這裡。'); return call('end_session', { summary: '（示範）中途停下。', takeaways: [] }); }
      if (fin && /下一節|沒有|沒問題/.test(text)) return call(fin, fin === 'end_session' ? { summary: '（示範）走完這一回。', takeaways: [] } : {});
      const k = text.trim().toUpperCase();
      if (q && /不確定|不知道/.test(text)) return call('submit_answer', { question_id: q, choice: 'unsure' });
      if (q && /^[A-D]$/.test(k)) return call('submit_answer', { question_id: q, choice: k });
      speak('（示範）我聽到了。你可以回答 A 到 D，或說「先到這裡」。'); turn();
    };
    const receive = m => {
      c.received.push(m);
      if (m.setup) {
        c.setup = m.setup;
        if (opts.rejectSetup && locked.realtimeInputConfig) return ws.close(1007, 'Request contains an invalid argument.');
        ws.send({ setupComplete: {} });
        return ws.send({ sessionResumptionUpdate: { newHandle: `h-${++handles}`, resumable: true } });
      }
      if (opts.manual) return;
      if (m.clientContent) return hear(m.clientContent.turns.at(-1).parts[0].text);
      for (const r of (m.toolResponse && m.toolResponse.functionResponses) || []) {
        if (r.name === 'show_question') { if (r.response.question_id) q = r.response.question_id; turn(); }
        if (r.name === 'submit_answer' && !r.response.error) follow(r.response);
        if (r.name === 'next_section') { if (r.response.error) speak('（示範）還有沒有想問的問題？'); turn(); }
        if (r.name === 'end_session') { speak('（示範）下次見。'); turn(); }
      }
    };
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { log, httpBase: `http://127.0.0.1:${port}`, wsBase: `ws://127.0.0.1:${port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

module.exports = { startMock };
