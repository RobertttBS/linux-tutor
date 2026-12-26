// 一堂課的執行狀態與工具。不碰網路和檔案，本機服務和瀏覽器版共用。
import { Lesson, ToolError } from './engine.mjs';
import { pointTarget, figParts, stepsShowing, evidencePoints } from './page.mjs';

const READER_HOLD_MS = 10000; // 讀者自己操作動畫後，這段時間內家教不換步
const TRANSCRIPT_MAX = 1e6; // 一堂課的逐字稿最多幾個字元；正常上課遠遠用不到
const PLAY_LOST_MS = 60000; // 播放中每一步都會回報。這麼久沒有回報，代表頁面已經關掉或重新整理

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/** 一堂課：進度（lesson）、教材頁，加上只在上課時需要的狀態 */
const newSession = ({ id, bank, page, section = 1, remote = false }) => ({
  lesson: new Lesson({ id, bank, start: Number(section), remote }), page, transcript: [], transcriptSize: 0, anims: new Map(), graded: new Map(),
});
const hasActivity = x => x.lesson.lastQuestion != null || x.lesson.deferred.length > 0 || x.lesson.records.some(r => r.probe || r.confirm.length > 0);

function pointAt(x, a) {
  const sec = x.page.sections[x.lesson.section.n - 1];
  const plans = [];
  const locate = (p, at = '') => {
    const fig = sec.blocks[p.block - 1]?.type === 'fig' ? sec.blocks[p.block - 1].fig : null;
    const anim = fig?.type === 'anim' ? fig : null;
    if (!fig || (p.step == null && p.move == null && p.part == null && p.from == null)) {
      if (p.step != null || p.move != null || p.part != null) throw new ToolError(`${at}〔${p.block}〕不是圖，不能指定第幾步或圖上的字`);
      return pointTarget(sec, p.block, p.from, p.to);
    }
    const key = `${x.lesson.section.n}:${p.block}`, seen = x.anims.get(key);
    let step = p.step ?? (anim ? p.from : null), until = p.until ?? (anim ? p.to : null), part = p.part ?? (!anim && p.from != null ? `${p.from}${p.to != null ? `-${p.to}` : ''}` : null);
    if (!anim && (p.step != null || p.move != null)) throw new ToolError(`${at}〔${p.block}〕不是動畫，沒有步數`);
    if (p.move != null) {
      if (!['next', 'prev'].includes(p.move)) throw new ToolError('move 只能是 next 或 prev');
      step = (seen?.step ?? 1) + (p.move === 'next' ? 1 : -1); until = null;
      if (step < 1 || step > anim.steps.length) throw new ToolError(step < 1 ? `${at}動畫已經在第 1 步` : `${at}動畫已經在最後一步（第 ${anim.steps.length} 步）`);
    }
    if (step != null && !(Number.isInteger(step) && step >= 1 && step <= anim.steps.length)) throw new ToolError(`${at}這張動畫只有第 1 到 ${anim.steps.length} 步`);
    const target = pointTarget(sec, p.block, null, null, { step, until, part });
    if (!target) throw new ToolError(`${at}圖上找不到「${part}」。圖上的字：${[...new Set(figParts(fig).map(f => f.label))].join('、').slice(0, 400)}`);
    if (anim && target.parts) {
      // 那一步看不到的東西標了也沒有反應，要讓家教知道
      const lo = target.step ?? seen?.step ?? 1, hi = target.until ?? lo, on = stepsShowing(anim, target.parts);
      if (!on.some(n => n >= lo && n <= hi)) throw new ToolError(`${at}動畫第 ${lo} 步看不到「${part}」，它出現在第 ${on.join('、')} 步。先停在那一步再標`);
    }
    if (target.step) {
      // 讀者剛自己操作過就不換步，頁面改成顯示按鈕
      if (seen?.reader && !(seen.step === target.step && !seen.playing) && Date.now() - seen.at < (seen.playing ? PLAY_LOST_MS : READER_HOLD_MS)) target.held = seen.step;
      else plans.push([key, { step: target.until || target.step }]);
    }
    return target;
  };
  const done = r => { for (const [k, v] of plans) x.anims.set(k, v); return r; };
  if (a.points !== undefined) {
    if (!Array.isArray(a.points) || a.points.length < 1 || a.points.length > 3) {
      throw new ToolError('points 必須是 1 到 3 處的陣列');
    }
    const targets = a.points.map((p, i) => {
      if (!p || typeof p !== 'object') throw new ToolError(`第 ${i + 1} 處格式不正確`);
      const target = locate(p, `第 ${i + 1} 處`);
      if (!target) throw new ToolError(`第 ${i + 1} 處沒有這個編號（${p.block}）。請用這一節教材裡〔〕的編號。`);
      if (target.type === 'code' && p.from != null && !target.lines) {
        throw new ToolError(`第 ${i + 1} 處的行號不在這個區塊`);
      }
      return target;
    });
    if (a.points.some((p, i) => targets[i].step && a.points.some((q, k) => k < i && q.block === p.block && targets[k].step))) throw new ToolError('同一張動畫一次只能停在一步。要講一小段，就給範圍，例如 4:2-4');
    return done({ target: targets[0], targets });
  }
  const target = locate(a);
  if (!target) throw new ToolError('沒有這個編號。請用這一節教材裡〔〕的編號。');
  return done({ target, targets: [target] });
}

/** 依據在哪幾處，最多 3 處。讀者正在看的動畫放第一個，畫面才不會捲離他看的地方 */
function autoPoints(x, evidence) {
  const points = evidencePoints(x.page.sections[x.lesson.section.n - 1], evidence), reader = points.length && readerView(x);
  return reader ? [...reader.filter(v => !points.some(p => p.block === v.block)).map(v => ({ block: v.block })), ...points].slice(0, 3) : points;
}

/** 由程式標出現在該講的地方，不靠模型記得標 */
function pointEvidence(x) {
  const pointed = autoPoints(x, x.lesson.evidence);
  return pointed.length ? { ...pointAt(x, { points: pointed }), pointed } : { pointed };
}

/** 模型可以呼叫的工具（point_evidence 只給程式用，不會告訴模型）。end_session 要存檔，由各版本自己加 */
const TOOL = {
  show_question: (x, a) => x.lesson.showQuestion(a),
  submit_answer: (x, a) => x.lesson.submitAnswer({ ...a, source: 'voice' }),
  next_section: (x, a) => x.lesson.nextSection(a),
  goto_section: (x, a) => x.lesson.gotoSection(a.section),
  defer_topic: (x, a) => x.lesson.deferTopic(a),
  point_at: pointAt,
  point_evidence: pointEvidence,
};

/** 讀者自己把這一節的動畫停在哪一步，讓家教從他正在看的地方講起 */
function readerView(x) {
  const out = [];
  for (const [key, v] of x.anims) { const [n, block] = key.split(':').map(Number); if (v.reader && n === x.lesson.section.n) out.push({ block, step: v.step }); }
  return out.length ? out : null;
}

/** 記下每一節是什麼時候確認完的，下課時才分得出頁面上的標記是之前還是之後標的 */
function noteGraded(x, result) {
  if (!result.already_answered && ['passed', 'review'].includes(x.lesson.record.status)) x.graded.set(x.lesson.section.n, Date.now());
}

/** 讀者在頁面上自己操作動畫；follow 是他按了「跳到家教講的第 n 步」，之後又由家教換步 */
function viewing(x, { fig, step, playing = false, follow = false }) {
  const blocks = x.page.sections[x.lesson.section.n - 1].blocks;
  const i = blocks.findIndex(b => b.type === 'fig' && b.fig.type === 'anim' && b.fig.id === fig);
  if (i < 0 || !Number.isInteger(step) || step < 1 || step > blocks[i].fig.steps.length) throw new HttpError(400, '這一節沒有這張動畫，或沒有這一步');
  x.anims.set(`${x.lesson.section.n}:${i + 1}`, follow === true ? { step } : { step, reader: true, playing: playing === true, at: Date.now() });
}

function addTranscript(x, lines) {
  if (!Array.isArray(lines)) throw new HttpError(400, 'lines 要是陣列');
  // 太長時丟掉後面的，不報錯：前端送失敗會放回佇列一直重送
  for (const l of lines) {
    if (x.transcriptSize > TRANSCRIPT_MAX) break;
    x.transcriptSize += JSON.stringify(l).length;
    x.transcript.push(x.transcriptSize > TRANSCRIPT_MAX ? { who: 'section', text: '逐字稿太長，之後的對話沒有記下' } : l);
  }
}

export { HttpError, TOOL, newSession, hasActivity, readerView, autoPoints, noteGraded, viewing, addTranscript };
