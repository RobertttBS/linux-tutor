// 示範課：在瀏覽器裡假裝成家教的連線，照預先寫好的講稿走完一節。不用 key，不連網，不出聲。
// 判定、出題和標示都由真正的課堂程式做，所以畫面和真的上課一樣。
// zephyr-tutor 和 linux-tutor 共用這個檔，兩邊要逐字相同。講稿在各自的 demo-script.mjs。

const wait = ms => new Promise(ok => setTimeout(ok, ms));

/** 給 LiveClient 用的假 WebSocket。pace 是每個字停幾毫秒，字幕才不會一次全部跳出來 */
const demoSocket = ({ script, reteach, onEnd, pace }) => class {
  constructor() { this.readyState = 0; this.n = 0; this.waiting = new Map(); setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.onopen?.(); }, 0); }
  get open() { return this.readyState === 1; }
  emit(o) { if (this.open) this.onmessage?.({ data: JSON.stringify(o) }); }
  close() { this.readyState = 3; }
  async speak(text) {
    for (const s of text.match(/[^。？！]+[。？！」]*/g) || []) {
      this.emit({ serverContent: { outputTranscription: { text: s } } });
      await wait(s.length * pace);
      if (!this.open) return;
    }
  }
  /** 呼叫工具，等課堂程式做完才往下 */
  call(name, args) {
    const id = `d${++this.n}`;
    this.emit({ toolCall: { functionCalls: [{ id, name, args }] } });
    return new Promise(ok => this.waiting.set(id, ok));
  }
  async ask(kind) { await this.call('show_question', { kind }); this.emit({ serverContent: { turnComplete: true } }); }
  async hello() { await this.speak(script.hello); await this.ask('probe'); }
  async graded(r) {
    if (r.kind === 'probe') {
      await this.speak(r.reply);
      for (const { point, say } of script.teach) { if (point) await this.call('point_at', point); await this.speak(say); }
      return this.ask('confirm');
    }
    if (!r.correct && !r.answer) { await this.speak(await reteach()); return this.ask('confirm'); } // 第一次答錯：換個講法，再考一題
    await this.speak(script.end);
    this.emit({ serverContent: { turnComplete: true } });
    if (this.open) onEnd();
  }
  send(raw) {
    const m = JSON.parse(raw);
    if (m.setup) return this.emit({ setupComplete: {} });
    for (const { id } of m.toolResponse?.functionResponses || []) { this.waiting.get(id)?.(); this.waiting.delete(id); }
    const text = m.clientContent?.turns.at(-1).parts[0].text || '', result = text.match(/判定結果：(\{.*\})$/s);
    if (result) this.graded(JSON.parse(result[1]));
    else if (text.includes('已經準備好了')) this.hello();
  }
};

/**
 * 交給 LiveClient 的選項，取代真的連線、麥克風和喇叭。
 * api 要用只存在記憶體裡的進度，示範才不會動到讀者的紀錄；load(題庫 id) 回傳 { bank, page }
 */
export function demoOptions({ api, script, load, onEnd = () => {}, pace = 100 }) {
  let lesson = null;
  const reteach = async () => (await load(script.bank)).bank.sections[script.section - 1].reteach;
  return {
    async api(name, body) {
      if (name === 'connect') return { url: 'demo:', model: 'demo', lesson };
      const r = await api(name, body);
      if (name === 'start') lesson = r; else if (r?.lesson) lesson = r.lesson;
      return r;
    },
    WebSocketImpl: demoSocket({ script, reteach, onEnd, pace }),
    speaker: { async unlock() {}, play() {}, clear() {}, async drained() {}, playing: () => false },
    mic: { async allow() {}, async start() {}, stop() {}, release() {}, headphones: async () => false },
    idleMs: 2 ** 31 - 1, // 示範不計費，停再久也不用自動暫停
  };
}

/** 離開示範要回到哪裡：從教材頁按進來的就回那一頁，其他回首頁。here 是示範頁自己的網址 */
export function backTo(referrer, here, home) {
  try {
    const from = new URL(referrer), at = new URL(here);
    if (from.origin === at.origin && from.pathname !== at.pathname) return from.href;
  } catch { /* 沒有上一頁 */ }
  return home;
}

/** 示範最後的三個出口。root 是網站根目錄 */
export function demoExits({ root, first }) {
  const el = document.createElement('div');
  el.className = 'tv-exits';
  el.innerHTML = `<p><b>示範結束。接下來要做什麼？</b></p>
    <a class="tq-btn main" href="${root}${first}">從第 1 章開始</a>
    <a class="tq-btn" href="${root}#chapters">挑一章</a>
    <a class="tq-btn" href="${root}${first}?tutor">設定語音家教</a>
    <p>語音家教要用你自己的 Gemini API key，費用算在你的 Google 帳號，須滿 18 歲。</p>`;
  return el;
}
