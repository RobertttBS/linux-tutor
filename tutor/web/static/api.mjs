// 本機服務 /api/tutor/* 的瀏覽器版。課堂邏輯和本機服務共用 core/，這裡只負責存在哪裡。
// 不碰畫面，所以可以在 Node 裡測試。
import { Lesson, ToolError } from '../core/engine.mjs';
import { checkBank } from '../core/bank.mjs';
import { connect } from '../core/gemini.mjs';
import { renderNote, renderTranscript, noteName, endInfo } from '../core/note.mjs';
import { TOOL, newSession, hasActivity, noteGraded, viewing, addTranscript } from '../core/session.mjs';

/** 題庫改過，存檔裡的題目就對不上了 */
const sig = bank => { let h = 5381; for (const c of JSON.stringify(bank)) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };

/**
 * load(id)   → { bank, page }
 * db         get、put、del（見 db.mjs）
 * progress   window.TutorProgress
 * getKey     使用者的 Gemini API key
 * lock(name) → 放開用的函式；別的分頁拿著就是 null
 */
export function createApi({ cfg, load, db, progress, getKey, lock = async () => () => {}, fetchImpl, now = () => new Date() }) {
  let x = null; // 這個分頁正在上的課
  const notes = new Map(); // 瀏覽器不給存時，還能從這裡下載
  const need = id => { if (!x || x.lesson.id !== id) throw new Error('這堂課已經不在了，請重新開始'); return x; };
  /** 這堂課之前的結果，寫筆記時用 */
  const before = ({ id, sections }) => new Map(sections.map(s => [s.n, progress.status(id, s.n)]).filter(([, s]) => s !== 'open'));

  /** 每次有變化就存，關掉分頁也接得回來。存不了時照常上課 */
  const save = s => db.put('lessons', { bank: s.lesson.bank.id, sig: s.sig, at: now().getTime(), lesson: s.lesson.save(), transcript: s.transcript, before: [...s.before] }).catch(() => { s.volatile = true; });

  /** 不給存的瀏覽器當成沒有存檔。逾時不行：可能有舊課，當成沒有就會被新課蓋掉 */
  const absent = e => { if (e?.code === 'db-timeout') throw e; return null; };
  async function saved(id, bank) {
    const d = await db.get('lessons', id).catch(absent);
    return d && { d, usable: d.sig === sig(bank) };
  }
  function restore(d, bank, page) {
    const s = newSession({ id: d.lesson.id, bank, page });
    s.lesson = Lesson.restore(bank, d.lesson);
    addTranscript(s, d.transcript);
    return Object.assign(s, { sig: sig(bank), before: new Map(d.before) });
  }

  async function finish(s, args = {}) {
    const { lesson, page } = s;
    if (!lesson.ended) {
      const at = now(), base = noteName(lesson, page, at);
      let file = `${base}.md`;
      for (let i = 2; notes.has(file) || await db.get('notes', file).catch(() => null); i++) file = `${base} (${i}).md`;
      const text = renderNote({ lesson, page, before: s.before, summary: args.summary, takeaways: Array.isArray(args.takeaways) ? args.takeaways : [], now: at });
      lesson.pending = null;
      lesson.ended = endInfo(lesson, file, s.before);
      s.note = { file, text, bank: lesson.bank.id, title: page.title, at: at.getTime() };
      notes.set(file, s.note);
    }
    // 道別在存筆記之後才說，所以每次都用最新的內容重寫逐字稿
    if (s.transcript.length) { s.note.transcript = renderTranscript({ note: lesson.ended.file, lesson, page, lines: s.transcript }); lesson.ended.transcript = s.note.transcript.file; }
    lesson.ended.kept = await db.put('notes', s.note).then(() => true, () => false);
    // 筆記存不進去時，課堂的存檔要留著。只刪一次：放掉鎖之後，存檔可能已經是別的分頁的新課
    if (lesson.ended.kept && !s.cleared) { s.cleared = true; await db.del('lessons', lesson.bank.id).catch(() => {}); }
    s.release?.(); s.release = null;
    return { saved: true, ...lesson.ended };
  }
  /** volatile：這個瀏覽器存不了，離開頁面要先警告 */
  const snap = s => ({ ...s.lesson.snapshot(), ...(s.volatile && { volatile: true }) });
  /** 模型收尾和使用者按結束可能同時發生，要排隊 */
  const end = (s, args) => (s.ending = (s.ending || Promise.resolve()).then(() => finish(s, args)));

  /** 確認題有結果就立刻記進度，不等下課 */
  function graded(s, result) {
    noteGraded(s, result);
    if (result.kind === 'confirm' && !result.already_answered && ['passed', 'review'].includes(s.lesson.record.status)) progress.set(s.lesson.bank.id, s.lesson.section.n, s.lesson.record.status, 'lesson');
  }

  const API = {
    async start({ bank: id, section = 1, resume = false }) {
      const { bank, page } = await load(id);
      const err = checkBank(bank, page);
      if (err.length) throw new Error('題目和教材的版本不同。請重新整理頁面後再試');
      // 同一個分頁重開同一回：沿用已經拿到的鎖。放掉再拿不一定馬上拿得到
      const held = x && !x.lesson.ended && x.lesson.bank.id === id ? x.release : null;
      const release = held || await lock(`tutor-lesson:${id}`);
      if (!release) throw new Error('這一回正在另一個分頁上課。請回到那個分頁，或先把它關掉');
      try {
        const old = await saved(id, bank);
        let previous;
        if (resume) {
          if (!old?.usable) throw new Error('上次的課接不回來了，請按「開始」重新上。確認過的進度都還在');
          x = restore(old.d, bank, page);
        } else {
          // 題庫改過就不能接著上，但節數相同時還能存成筆記
          if (old && old.d.lesson.records.length === bank.sections.length) {
            const s = restore(old.d, bank, page);
            if (hasActivity(s)) { const { file, kept } = await end(s); previous = { bank: id, file, kept }; }
          } else if (old) previous = { bank: id, file: null };
          if (old) await db.del('lessons', id).catch(() => {});
          x = Object.assign(newSession({ id: crypto.randomUUID(), bank, page, section }), { sig: sig(bank), before: before(bank) });
        }
        x.release = release;
        if (hasActivity(x)) await save(x);
        return { ...snap(x), ...(previous && { previous }) };
      } catch (e) { release(); throw e; }
    },
    /** 這一回有沒有上到一半的課 */
    async unfinished({ bank: id }) {
      const old = await db.get('lessons', id).catch(() => null);
      if (!old) return { lesson: null };
      const { bank } = await load(id);
      if (old.sig !== sig(bank)) return { lesson: null };
      const { section } = Lesson.restore(bank, old.lesson);
      return { lesson: { section: { n: section.n, title: section.title }, at: old.at } };
    },
    async connect({ id, plain = false }) {
      const s = need(id), key = getKey();
      if (s.lesson.ended) throw new Error('這堂課已經結束');
      if (!key) throw new Error('還沒有 API key。請按「API key」貼上');
      const c = await connect({ cfg: { ...cfg, key, keyHint: '請按「API key」換一把，再按「繼續」' }, lesson: s.lesson, page: s.page, plain, fetchImpl });
      return { ...c, lesson: snap(s) };
    },
    async tool({ id, name, args, said }) {
      const s = need(id), a = { ...(args && typeof args === 'object' ? args : {}), said };
      try {
        if (name === 'end_session') return { result: { ...await end(s, a), directive: '筆記已經存好。說一句簡短的道別就停下來。' }, lesson: snap(s) };
        if (!Object.hasOwn(TOOL, name)) throw new ToolError(`沒有這個工具：${name}`);
        if (s.lesson.ended) throw new ToolError('這堂課已經結束');
        const result = TOOL[name](s, a);
        if (name === 'submit_answer') graded(s, result);
        if (name !== 'point_at') save(s);
        return { result, lesson: snap(s) };
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
        return { result: { error: e.message }, lesson: snap(s) };
      }
    },
    async answer({ id, question_id, choice }) {
      const s = need(id);
      if (s.lesson.ended) throw new Error('這堂課已經結束');
      const result = s.lesson.submitAnswer({ question_id, choice, source: 'click' });
      graded(s, result); save(s);
      return { result, lesson: snap(s) };
    },
    async viewing({ id, ...what }) { viewing(need(id), what); return {}; },
    async transcript({ id, lines }) { const s = need(id); addTranscript(s, lines); if (!s.lesson.ended && hasActivity(s)) save(s); return {}; },
    async log() { return {}; },
    async end({ id }) { const s = need(id), result = await end(s); return { result, lesson: snap(s) }; },
    async note({ file }) { return notes.get(file) || db.get('notes', file); },
  };
  return async (name, body = {}) => {
    if (!Object.hasOwn(API, name)) throw new Error(`沒有這個功能：${name}`);
    return API[name](body);
  };
}
