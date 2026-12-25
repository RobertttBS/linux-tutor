// 麥克風與喇叭
export function floatToPcm16(f) {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
  return out;
}
export function toBase64(buf) {
  const b = new Uint8Array(buf); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function pcm16ToFloat(base64) {
  const s = atob(base64), n = s.length >> 1, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = s.charCodeAt(2 * i) | (s.charCodeAt(2 * i + 1) << 8); out[i] = (v & 0x8000 ? v - 0x10000 : v) / 0x8000; }
  return out;
}
export const rateOf = (mime, d = 24000) => Number((/rate=(\d+)/.exec(mime || '') || [])[1]) || d;

export class Mic {
  /** 要在使用者按下按鈕時先呼叫，拿到授權後才連線 */
  async allow() {
    if (this.stream && this.stream.getAudioTracks().some(t => t.readyState === 'live')) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  }
  async start(onChunk) {
    this.stop();
    const run = this.run = {};
    await this.allow();
    const ctx = new AudioContext({ sampleRate: 16000 }); // Live API 要 16 kHz，由瀏覽器轉換
    if (ctx.state !== 'running') await ctx.resume();
    await ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
    if (this.run !== run) return void ctx.close();
    const src = ctx.createMediaStreamSource(this.stream);
    const tap = new AudioWorkletNode(ctx, 'mic-tap', { numberOfOutputs: 0 });
    tap.port.onmessage = ev => {
      if (this.run !== run) return;
      this.onLevel?.(ev.data.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      onChunk(toBase64(floatToPcm16(ev.data).buffer), `audio/pcm;rate=${ctx.sampleRate}`);
    };
    src.connect(tap);
    this.ctx = ctx;
  }
  /** 看預設輸出是不是耳機。認不出來就當成喇叭，比較不會出錯 */
  async headphones() {
    const out = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
    return /head(phone|set)|ear(phone|bud|pod)|airpods|buds|耳機/i.test((out.find(d => d.deviceId === 'default') || out[0])?.label || '');
  }
  get label() { return this.stream?.getAudioTracks()[0]?.label || '未知的麥克風'; }
  stop() { this.run = null; if (this.ctx) { this.ctx.close(); this.ctx = null; } }
  /** 整堂課結束時才放掉麥克風，瀏覽器的錄音標示也會消失 */
  release() { this.stop(); if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
}

export class Speaker {
  constructor() { this.nodes = new Set(); this.at = 0; }
  unlock() { this.ctx ??= new AudioContext(); return this.ctx.resume(); }
  play(base64, mime) {
    const f = pcm16ToFloat(base64);
    if (!f.length || !this.ctx) return;
    const buf = this.ctx.createBuffer(1, f.length, rateOf(mime));
    buf.copyToChannel(f, 0);
    const n = this.ctx.createBufferSource(); n.buffer = buf; n.connect(this.ctx.destination);
    this.at = Math.max(this.at, this.ctx.currentTime + 0.05);
    n.start(this.at); this.at += buf.duration;
    this.nodes.add(n); n.onended = () => this.nodes.delete(n);
  }
  /** 多算 0.4 秒，等房間裡的餘音散掉 */
  playing() { return !!this.ctx && this.at > 0 && this.ctx.currentTime < this.at + 0.4; }
  clear() { for (const n of this.nodes) { n.onended = null; try { n.stop(); } catch { /* 已經停了 */ } } this.nodes.clear(); this.at = 0; }
  /** 等到現在已排進來的聲音播完；中途被 clear() 清掉就立刻結束 */
  async drained() {
    const end = this.at, left = () => (this.ctx && this.at ? (end - this.ctx.currentTime) * 1000 : 0);
    const stop = Date.now() + left() + 1000; // 音效裝置停住時也不會一直等
    while (left() > 0 && Date.now() < stop) await new Promise(r => setTimeout(r, Math.min(left(), 100)));
  }
}
