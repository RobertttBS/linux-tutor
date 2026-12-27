// 和 Gemini Live 的連線：收發訊息、轉送工具呼叫、斷線續接。
// 不碰畫面，也不碰音效裝置，所以可以在 Node 裡測試。

// 模型偶爾不呼叫工具，而是把呼叫寫成文字說出來，例如 <tools> <tool_call> show_question{kind:confirm} </tool_call> </tools>。
// 這種文字不會觸發任何動作，也不該讓使用者看到。
const LEAK = /<\s*tool_call\s*>\s*(\w+)([^<]*)(<?)/g;
/** {block:3, part:"next"} → 物件。鍵和值都可能沒有引號 */
const leakArgs = s => Object.fromEntries([...s.matchAll(/["']?(\w+)["']?\s*:\s*(?:"([^"]*)"|'([^']*)'|([^,}\s][^,}]*))/g)].map(([, k, a, b, c]) => { const v = (a ?? b ?? c).trim(); return [k, /^-?\d+$/.test(v) ? Number(v) : v]; }));
/** 拿掉這種標籤。轉文字是一小段一小段來的：done=false 時，結尾還看不出是不是標籤的部分先留著 */
const untag = (s, done) => {
  s = s.replace(/<\s*(tools|tool_call)\s*>[\s\S]*?<\s*\/\s*\1\s*>/g, '').replace(/<\s*\/?\s*(tools|tool_call)\b[\s\S]*$/, '');
  return done ? s : s.replace(/<[\s/]*[a-z_]{0,9}\s*$/, '');
};
/** 家教請使用者看畫面上的題目 */
const CLAIM = /請[^。？！]{0,8}看[^。？！]{0,6}畫面[^。？！]{0,3}題目|題目[^。？！]{0,6}顯示在畫面上/;
const SENTENCE = /[。.！!？?…」）)]\s*$/; // 一句話講完了
const TAUGHT = 60; // 講了這麼多字才算講解過，和 engine.mjs 的 showQuestion 相同

const GO = /(進|进|到|去|換|换|上|跳|繼續|继续|開始|开始|往|來|来|看|講|讲|直接).{0,8}下一[節节](?![點点])|^.{0,6}下一[節节個个](吧|了|好了)*$|next ?section|move ?on|跳[過过].{0,4}[節节](?![點点])|^.{0,6}跳[過过](吧|了|好了)*$|skip ?(this|the|it)/;
const WAIT = /不要|不想|先不|別[進去換跳]|别[进去换跳]|等一下|等等|等下|還沒|还没|還有|还有|什麼|什么|怎麼|怎么|哪|wait|notyet|don'?t|what|why|how/;
const OK = /^(嗯+|呃|啊|那|喔|哦|都|我|應該|应该|目前|謝謝|谢谢|了|吧|的|[沒没]有?(其他|其它|特別|特别)?的?(什麼|什么)?(問題|问题|疑問|疑问|了)?|好|可以|行|繼續|继续|不用|走|okay|ok|no|yes|sure|continue|next)+$/;
/** 使用者說的話是不是同意換節。'go'：明說要換；'ok'：「沒有」「好」這類回應，要家教也判斷是要換才算；''：不是 */
export function consent(text) {
  const s = String(text || '').toLowerCase().replace(/[\s，。、,.!！?？~～…]/g, '');
  if (GO.test(s)) return WAIT.test(s) ? '' : 'go';
  return !/[?？]/.test(text) && OK.test(s) ? 'ok' : '';
}

/** 這一節還沒確認完也算數的換節：整句就是要換節，不是順口提到「下一節」 */
const COMMAND = /(下一[節节]|[這这本]?一?[節节]|nextsection|moveon|skip(this|the|it).*)(吧|了|啦|好了|可以|嗎|吗|謝謝|谢谢|please)*$/;
export const command = text => { const s = String(text || '').toLowerCase().replace(/[\s，。、,.!！?？~～…]/g, ''); return consent(text) === 'go' && s.length <= 24 && COMMAND.test(s) && !/(?<![問问])[題题]|是不是|才/.test(s); };
/** 問「要不要自己按結束」，不是要家教現在結束 */
const ASKS_BUTTON = /按.{0,6}(結束|结束|存)|自己.{0,3}(按|結束|结束)|怎[麼么].{0,4}(結束|结束)/;
const asksButton = text => ASKS_BUTTON.test(text) && !/幫|帮/.test(text);

export class LiveClient {
  /**
   * api(name, body)  呼叫本機服務
   * speaker          { play(base64, mime), clear(), drained(), playing() }
   * mic              { start(onChunk), stop() }，onChunk(base64, mime)
   * on(type, data)   畫面事件：state, lesson, question, graded, section, me, tutor, turn, point, ended, error
   */
  constructor({ api, speaker, mic, on, WebSocketImpl = globalThis.WebSocket, idleMs = 5 * 60e3, retryMs = 800, lateMs = 800, sentenceMs = 4000, byeMs = 12000 }) {
    Object.assign(this, { api, speaker, mic, on: (t, d) => { this.record(t, d); if (t === 'lesson') this.lesson = d; on(t, d); }, WS: WebSocketImpl, idleMs, retryMs, lateMs, sentenceMs, byeMs });
    this.heard = ''; // 使用者最近說的一句話
    this.moving = false; this.changing = false;
    this.going = false; this.held = []; // 使用者說了要換節：家教的回應先扣著，確定換節就丟掉
    this.id = null; this.ws = null; this.handle = null; this.gen = 0; this.pointSeq = 0; this.said = 0; this.turnSaid = ''; this.shown = 0; this.leaks = 0;
    this.marked = false; // 目前這一題出現後，標示過沒有
    this.replied = false; this.taught = 0; // 目前這一題出現後，使用者說過話沒有；他說話之後，家教講了幾個字
    this.lines = []; this.cur = null; this.sending = Promise.resolve(); // 還沒送到本機服務的逐字稿
    this.duplex = false; // 戴耳機才邊播邊收音；用喇叭時，家教會聽到自己而一直中斷
    this.plain = false; this.retries = 0; this.state = 'idle'; this.busy = false; this.cancelled = new Set();
  }

  /** 逐字稿：每一輪結束就送到本機服務，下課時才寫成檔案 */
  record(type, d) {
    const add = (who, text) => { this.cur = { t: Date.now(), who, text }; this.lines.push(this.cur); };
    if (type === 'me') { this.heard = this.cur?.who === 'me' ? this.heard + d : d; this.replied = true; this.reminded = false; this.settle(); }
    if (type === 'me' || type === 'tutor') { if (this.cur?.who === type) this.cur.text += d; else add(type, d); }
    else if (type === 'lesson' && d.section.n !== this.lesson?.section.n) add('section', `第 ${d.section.n} 節：${d.section.title}`);
    else if (type === 'question' && d.question_id !== this.asked) { this.asked = d.question_id; this.replied = false; this.taught = 0; this.marked = false; add('question', `${d.question} ${d.options.map(o => `${o.key}. ${o.text}`).join('；')}`); }
    else if (type === 'graded') { this.heard = ''; add('graded', `選 ${d.choice || '不確定'}${d.kind === 'confirm' ? (d.correct ? '，答對' : '，沒答對') : ''}`); }
    else if (type === 'turn') this.flush();
  }
  flush() {
    this.cur = null;
    return this.sending = this.sending.then(async () => {
      const lines = this.lines.splice(0);
      if (!lines.length || !this.id) return;
      try { await this.api('transcript', { id: this.id, lines }); } catch { this.lines.unshift(...lines); } // 送不出去就留到下一次
    });
  }

  log(line) { this.api('log', { line }).catch(() => {}); }
  setState(s, detail) { this.state = s; this.log(`狀態 ${s} ${detail || ''}`); this.on('state', { state: s, detail }); }

  async start(what) {
    const lesson = await this.api('start', what);
    this.id = lesson.id;
    this.on('lesson', lesson);
    if (lesson.pending) this.on('question', lesson.pending); // 接著上次時，還沒作答的題目要回到畫面上
    await this.open();
  }

  /** resume=true 時用續接代碼接回同一段對話 */
  async open({ resume = false } = {}) {
    const gen = ++this.gen;
    this.setState('connecting');
    let c;
    try { c = await this.api('connect', { id: this.id, plain: this.plain }); }
    catch (e) { if (gen === this.gen) this.fail(e.message); return; }
    if (gen !== this.gen) return; // 等 token 的時候，使用者已經按了暫停或結束
    this.on('lesson', c.lesson);
    const handle = resume ? this.handle : null;
    if (!resume) this.handle = null;
    const ws = this.ws = new this.WS(c.url);
    ws.binaryType = 'arraybuffer';
    this.ready = false;
    let chain = Promise.resolve(); // 工具呼叫要等本機服務，訊息仍然依序處理
    ws.onopen = () => ws.send(JSON.stringify({ setup: { model: c.model, sessionResumption: handle ? { handle } : {} } }));
    ws.onmessage = ev => {
      chain = chain.then(async () => {
        if (gen !== this.gen) return;
        const d = ev.data;
        const text = typeof d === 'string' ? d : new TextDecoder().decode(d instanceof ArrayBuffer ? d : await d.arrayBuffer());
        await this.receive(JSON.parse(text), { resumed: !!handle });
      }).catch(e => { if (gen === this.gen) this.fail(e.message); });
    };
    ws.onclose = ev => { chain = chain.then(() => { if (gen === this.gen) this.lost(ev, { resumed: !!handle }); }); };
  }

  send(msg) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  say(text) { this.send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }); }

  async receive(m, { resumed } = {}) {
    if (this.going && (m.serverContent || m.toolCall)) { // 聽到的話照常處理，他可能會改口
      const { inputTranscription, ...rest } = m.serverContent || {};
      this.held.push({ toolCall: m.toolCall, serverContent: m.serverContent && rest });
      m = { ...m, toolCall: null, serverContent: inputTranscription && { inputTranscription } };
    }
    if (m.setupComplete) {
      this.ready = true; this.busy = false;
      this.setState('live'); this.touch();
      await this.mic.start((data, mimeType) => { if (this.ready) this.send({ realtimeInput: { audio: { data: this.listening ? data : data.replace(/[^=]/g, 'A'), mimeType } } }); }); // 全 A 就是靜音
      // Live API 要先收到使用者的話才會開口
      // 暫停時點選的作答，接回來要補送。新開的對話已經從進度知道結果，不用補
      const missed = this.missed; this.missed = null;
      if (!resumed) this.say('【畫面】使用者已經準備好了，請依目前進度開始。');
      else if (missed) this.say(missed);
      return;
    }
    if (m.sessionResumptionUpdate) {
      const u = m.sessionResumptionUpdate;
      if (u.resumable && u.newHandle) this.handle = u.newHandle;
    }
    if (m.toolCallCancellation) for (const id of m.toolCallCancellation.ids || []) this.cancelled.add(id);
    if (m.serverContent) this.content(m.serverContent);
    if (m.toolCall) await this.tools(m.toolCall.functionCalls || []);
    if (m.goAway) { this.leaving = true; if (!this.busy) this.reconnect(); }
  }

  get listening() { return this.duplex || !this.speaker.playing(); }
  /** 按「我要插話」：這一輪剩下的話不再播，馬上開始聽 */
  hush() { this.log('按了插話'); this.touch(); this.pointSeq++; this.hushed = this.busy; this.speaker.clear(); } // 這一輪已經說完時，不能吃掉下一輪

  content(c) {
    if (this.hushed) { if (c.interrupted || c.turnComplete) this.hushed = false; else c = { ...c, modelTurn: null, outputTranscription: null }; }
    if (c.interrupted) { this.caption(true); if (this.cur?.who === 'tutor') this.cur.text += '（說到這裡被打斷）'; this.log('被打斷：Gemini 判斷有人說話'); this.pointSeq++; this.speaker.clear(); }
    for (const p of (c.modelTurn && c.modelTurn.parts) || []) if (p.inlineData) { this.busy = true; this.speaker.play(p.inlineData.data, p.inlineData.mimeType); }
    if (c.inputTranscription && c.inputTranscription.text) { this.touch(); this.on('me', c.inputTranscription.text); }
    if (c.outputTranscription && c.outputTranscription.text) { this.busy = true; this.turnSaid += c.outputTranscription.text; this.caption(false); }
    if (c.turnComplete || c.interrupted) {
      this.caption(true);
      const raw = this.turnSaid, text = untag(raw, true);
      // 連線能撐過一輪對話，才算真的恢復正常
      this.busy = false; this.retries = 0; this.on('turn');
      // 標示完只說一兩句、也沒有問問題就結束這一輪時，要請它接著講，不然會一直沉默
      const mute = this.pointed && text.length < 60 && !/[?？]\s*$/.test(text) && !c.interrupted;
      this.pointed = false; this.turnSaid = ''; this.shown = 0; this.leaks = 0;
      const started = this.lesson?.started, fixed = !c.interrupted && !this.finishing && this.makeUp(raw, text);
      if (mute && !(started && fixed)) this.say('【畫面】已經標好了，請直接接著講解，不要重複剛才說過的話。');
      if (this.finishing) return void this.finish().catch(e => this.fail(e.message));
      if (this.leaving) this.reconnect();
    }
  }

  /** 把這一輪還沒顯示的話送到畫面和逐字稿 */
  caption(done) {
    // 標示要跟著聲音，標籤一完整就執行，不等這一輪結束
    const calls = [...this.turnSaid.matchAll(LEAK)].filter(m => done || m[3]);
    for (const [, name, args] of calls.slice(this.leaks)) if (name === 'point_at') this.pointLeak(leakArgs(args));
    this.leaks = calls.length;
    const add = untag(this.turnSaid, done).slice(this.shown);
    if (!add) return;
    this.shown += add.length; this.said += add.length; if (this.replied) this.taught += add.length;
    this.on('tutor', add);
    if (this.stale && !this.marked) this.mark(); // 沒有作答就開始講解，也要標
  }

  async pointLeak(args) {
    const gen = this.gen, { result } = await this.api('tool', { id: this.id, name: 'point_at', args }).catch(e => ({ result: { error: e.message } }));
    this.log(`標示變成文字，由程式執行 ${result.error || ''}`);
    if (gen === this.gen && !result.error) { this.pointed = true; this.pointWhenHeard(result.targets); }
  }

  /** 由程式標出接下來要講的地方。模型常常忘記標；它自己有標時會換成它標的。回傳給模型看的編號 */
  async mark() {
    this.marked = true;
    const gen = this.gen, { result } = await this.api('tool', { id: this.id, name: 'point_evidence', args: {} }).catch(() => ({ result: {} }));
    if (gen !== this.gen || !result.targets) return {};
    this.pointWhenHeard(result.targets);
    return { pointed: result.pointed };
  }

  /** 使用者用自己的話回答探底題、家教沒有送出作答就講解完了：探底題還掛著，要收掉才出得了確認題 */
  get stale() { return this.lesson?.pending?.kind === 'probe' && this.replied && this.taught >= TAUGHT; }

  /** 模型偶爾只說要出題、卻沒有真的呼叫工具。這時由程式補上，課程才不會停住。有補就回傳 true */
  makeUp(raw, text) {
    if (!this.lesson) return false;
    const leaks = [...raw.matchAll(LEAK)].filter(m => m[1] !== 'point_at'), [, name, args = ''] = leaks.find(m => m[1] === 'show_question') || leaks[0] || [];
    const act = p => { p.catch(e => this.fail(e.message)); return true; };
    if (!this.lesson.started) return act(this.ask('probe'));
    if (name === 'show_question' ? !/probe/.test(args) && (this.lesson.upcoming?.kind === 'confirm' || this.stale) : this.lesson.upcoming?.kind === 'confirm' && CLAIM.test(text)) return act(this.ask('confirm'));
    if (!name || name === 'show_question' || this.reminded) return false;
    this.reminded = true; this.log(`工具 ${name} 變成文字，沒有執行`); // 使用者下次說話前只提醒一次
    this.say('【畫面】剛才的動作沒有執行。請真的呼叫工具，不要把工具名稱說出來。');
    return true;
  }

  async ask(kind) {
    const gen = this.gen, { result, lesson } = await this.api('tool', { id: this.id, name: 'show_question', args: { kind, ...(kind === 'confirm' && this.stale && { skip_probe: true }) }, said: this.said });
    if (gen !== this.gen) return;
    if (result.error) { if (kind === 'confirm') this.say(`【畫面】題目沒有出現：${result.error}`); return; }
    this.log(`程式補上${kind === 'probe' ? '探底' : '確認'}題`);
    this.on('lesson', lesson); await this.speaker.drained(); this.on('question', result);
    this.say(`【畫面】題目已經顯示在畫面上：${JSON.stringify(result)}。請把題目唸出來，然後等使用者回答。`);
  }

  get now() { return this.lesson.records.find(r => r.n === this.lesson.section.n); }
  /** 這一節確認完了：通過，或兩題都答錯標成待複習 */
  get done() { return !!this.lesson && this.now.status !== 'open'; }
  get last() { return this.lesson.section.n >= this.lesson.records.at(-1).n; }
  /** 使用者同意換節了沒。還沒確認完就要跳過時，一定要明說 */
  agreed() { const c = consent(this.heard); return c === 'go' || (c === 'ok' && this.done); }
  /** 家教自己想換節或收尾，但使用者還沒表示 */
  early({ name, args }) {
    if (name === 'next_section') return !this.last && (this.done || args?.skip === true) && !this.agreed();
    return name === 'end_session' && ((this.done && !this.heard) || asksButton(this.heard));
  }
  /** 使用者的話轉成文字可能比工具呼叫晚到，等一下再看一次；還是沒有就不照做 */
  hold(fc) {
    const gen = this.gen;
    setTimeout(() => {
      if (gen !== this.gen || this.cancelled.has(fc.id)) return;
      if (!this.early(fc)) return void this.tools([fc]).catch(e => this.fail(e.message));
      this.log(`工具 ${fc.name} 沒有執行：使用者還沒同意`);
      const where = this.done && this.last ? '' : '（在「⋯」裡）'; // 最後一節上完才直接出現在控制列
      const ask = fc.name === 'next_section' ? (this.done ? '問他還有沒有想問的問題，告訴他可以按「進入下一節」，或跟你說要進下一節' : '這一節還沒確認。他想跳過的話，請他說「跳過這一節」') : asksButton(this.heard) ? `回答他：對，請按面板的「結束並存筆記」${where}，筆記和逐字稿就會存好` : `問他還有沒有想問的問題，沒有的話請他按面板的「結束並存筆記」${where}`;
      this.send({ toolResponse: { functionResponses: [{ id: fc.id, name: fc.name, response: { error: '沒有執行。使用者還沒有表示同意。', directive: `還留在這一節。沒講完的話先講完，再${ask}。然後停下來等他，他回應之前不要再呼叫。` } }] } });
    }, this.lateMs);
  }
  /** 使用者明說要換節。家教自己說這一節講完了、題目其實還沒問完時也算，不能再塞一題給他 */
  get wants() { return this.state === 'live' && this.ready && !this.finishing && !this.last && (this.done ? consent(this.heard) === 'go' : command(this.heard)); }
  /** 轉文字是一段一段來的：等一下，確定他說完了就由程式換節，不等家教回話 */
  settle() {
    clearTimeout(this.goTimer);
    if (!this.wants) return this.release();
    this.going = true;
    this.goTimer = setTimeout(() => this.go().catch(e => this.fail(e.message)), this.lateMs);
  }
  async go() {
    const gen = this.gen;
    this.log('使用者說要換節，由程式換'); this.pointSeq++; this.speaker.clear();
    await this.speaker.drained();
    if (gen !== this.gen) return;
    if (this.wants) await this.changeSection(!this.done); else this.release();
  }
  /** 他改口了：把扣著的回應放出來 */
  release() {
    if (!this.going) return;
    this.going = false;
    const gen = this.gen;
    (async () => { for (const m of this.held.splice(0)) if (gen === this.gen) await this.receive(m); })().catch(e => { if (gen === this.gen) this.fail(e.message); });
  }
  /** 使用者口頭同意換節：等家教把這一句說完 */
  async moveOn(skip = false) {
    if (this.moving) return;
    this.moving = true;
    const gen = this.gen;
    try { await this.spoken(); if (gen === this.gen && this.agreed()) await this.changeSection(skip); } finally { this.moving = false; } // 途中說「等一下」就不換
  }
  /** 按「進入下一節」；skip：按「跳過這一節」，還沒確認完也換 */
  async nextSection({ skip = false } = {}) {
    if (this.changing || this.last) return; // 連按兩下不能跳兩節
    this.touch(); this.speaker.clear(); return this.changeSection(skip);
  }

  /** 工具呼叫常在一句話的中間送到，後半句晚一點才來。等這一句講完、播完 */
  async spoken() {
    const stop = Date.now() + this.sentenceMs;
    await this.speaker.drained();
    while (this.busy && Date.now() < stop && this.turnSaid && !SENTENCE.test(untag(this.turnSaid, true))) { await new Promise(r => setTimeout(r, 50)); await this.speaker.drained(); }
  }

  async tools(calls) {
    this.touch();
    const gen = this.gen, responses = [];
    let after = null;
    for (const fc of calls) {
      if (this.cancelled.has(fc.id)) continue;
      if (this.early(fc)) { this.hold(fc); continue; }
      if (fc.name === 'next_section' && !this.last && (this.done || fc.args?.skip === true)) return void this.moveOn(fc.args?.skip === true).catch(e => this.fail(e.message)); // 不等它：後面的話還要收
      const { result, lesson } = await this.api('tool', { id: this.id, name: fc.name, args: { ...fc.args, ...(fc.name === 'show_question' && fc.args?.kind === 'confirm' && this.stale && { skip_probe: true }) }, said: this.said });
      this.log(`工具 ${fc.name} ${result.error || ''}`);
      if (gen !== this.gen) return;
      this.on('lesson', lesson);
      // 標示和默記不需要模型回應，SILENT 才不會讓它停下來重新開口
      responses.push({ id: fc.id, name: fc.name, response: result, ...(['point_at', 'defer_topic'].includes(fc.name) && { scheduling: 'SILENT' }) });
      if (result.error) continue;
      if (fc.name === 'show_question') this.spoken().then(() => { if (!this.closing) this.on('question', result); }); // 講完才跳題目
      if (fc.name === 'submit_answer' && !result.already_answered) { this.said = 0; this.on('graded', result); Object.assign(result, await this.mark()); if (gen !== this.gen) return; }
      if (fc.name === 'point_at') this.pointed = true, this.pointWhenHeard(result.target);
      if (fc.name === 'end_session') after = 'end';
    }
    if (responses.length) this.send({ toolResponse: { functionResponses: responses } });
    if (after === 'end') this.wrapUp();
  }

  /** 等目前已排進喇叭的聲音播完再標示，不阻塞工具回應 */
  async pointWhenHeard(target) {
    this.marked = true;
    const token = ++this.pointSeq;
    await this.speaker.drained();
    if (token === this.pointSeq) this.on('point', target);
  }

  /** 下一節用新的連線，模型只會拿到那一節的教材 */
  async changeSection(skip = false) {
    this.changing = true;
    try { await this.change(skip); } finally { this.changing = false; }
  }
  async change(skip) {
    const gen = ++this.gen; // 舊連線之後的訊息和斷線都不用再理
    this.ready = false; this.handle = null; // 續接代碼屬於上一節，不能帶過來
    await this.speaker.drained();
    if (gen !== this.gen) return;
    this.heard = '';
    let r;
    try { r = await this.api('tool', { id: this.id, name: 'next_section', args: { skip } }); }
    catch (e) { if (gen === this.gen) this.fail(e.message); return; }
    if (gen !== this.gen) return;
    const { result, lesson } = r;
    this.log(`工具 next_section ${result.error || ''}`);
    this.drop();
    this.on('section'); this.on('lesson', lesson);
    await this.open();
  }

  /** 使用者在畫面上點選 */
  async pick(question_id, choice) {
    const { result, lesson } = await this.api('answer', { id: this.id, question_id, choice });
    this.touch(); this.pointSeq++; this.said = 0; this.speaker.clear();
    this.on('lesson', lesson); this.on('graded', result);
    Object.assign(result, await this.mark());
    const text = `【畫面】使用者點選作答。判定結果：${JSON.stringify(result)}`;
    if (this.ready && this.ws?.readyState === 1) this.say(text); else this.missed = text;
  }

  /** 文字輸入：不方便說話時用 */
  type(text) { this.touch(); this.pointSeq++; this.speaker.clear(); this.on('me', text); this.on('turn'); if (!this.going) this.say(text); }

  touch() { clearTimeout(this.idle); this.idle = setTimeout(() => { if (this.state === 'live') this.pause('5 分鐘沒有互動，已自動暫停'); }, this.idleMs); this.idle.unref?.(); }

  drop() {
    this.gen++; this.pointSeq++; clearTimeout(this.goTimer); this.going = false; this.held = []; this.hushed = false; this.pointed = false; this.turnSaid = ''; this.shown = 0; this.leaks = 0; this.ready = false; this.leaving = false; this.busy = false; clearTimeout(this.idle); clearTimeout(this.timer);
    this.mic.stop();
    if (this.ws) { try { this.ws.close(1000); } catch { /* 已經關了 */ } this.ws = null; }
  }

  pause(detail) { this.drop(); this.speaker.clear(); this.setState('paused', detail); }
  resume() { this.retries = 0; return this.open({ resume: !!this.handle }); }

  reconnect() { const resume = !!this.handle; this.drop(); return this.open({ resume }); }

  lost(ev, { resumed }) {
    const wasReady = this.ready;
    this.drop();
    if (this.finishing) return void this.finish().catch(e => this.fail(e.message));
    if (ev.code === 1008 && /inactivity/i.test(ev.reason || '')) return this.setState('paused', '太久沒有聲音，連線已暫停');
    const why = `${ev.reason || '連線中斷'}（代碼 ${ev.code || '無'}）`;
    if (this.retries >= 3) return this.fail(why);
    this.retries++;
    if (!wasReady) {
      // 還沒接上就被拒絕：先放棄續接，再放棄選用設定
      if (resumed) this.handle = null; else if (!this.plain) this.plain = true; else return this.fail(why);
    }
    this.setState('connecting', '重新連線');
    this.timer = setTimeout(() => this.open({ resume: !!this.handle }), this.retryMs * this.retries);
  }

  fail(message) { this.drop(); this.speaker.clear(); this.setState('error', message); }

  /** 筆記已存，等家教道別完再關 */
  wrapUp(more = 3) { // 還在說話就再等，不能切斷在句子中間
    this.finishing = true;
    this.timer = setTimeout(() => { if (more && (this.busy || this.speaker.playing())) this.wrapUp(more - 1); else this.finish().catch(e => this.fail(e.message)); }, this.byeMs); this.timer.unref?.();
  }
  async finish() {
    if (this.closing) return;
    this.closing = true;
    let lesson;
    await this.flush();
    try { ({ lesson } = await this.api('end', { id: this.id })); } catch (e) { this.closing = false; throw e; }
    await this.speaker.drained();
    this.drop(); this.setState('ended'); this.on('ended', { ...lesson.ended, unsaved: this.lines.length });
  }
  /** 按「結束並存筆記」：不等模型，直接用目前的紀錄存 */
  async stop() { this.speaker.clear(); return this.finish(); }
}
