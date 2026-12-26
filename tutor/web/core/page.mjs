// 讀 code-story 產生的頁面：取出 const D = {...}，把小節轉成純文字

function extractData(html) {
  const m = html.match(/^const D = (\{.*\});\s*$/m);
  if (!m) throw new Error('頁面裡找不到 const D = {...}，code-story 的輸出格式可能改了');
  return JSON.parse(m[1]);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
function strip(html) {
  return String(html ?? '')
    // 上標不能直接去掉標籤：2<sup>21</sup> 會變成 221
    .replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, ' 的 $1 次方')
    .replace(/<(\/p|\/li|br|\/div|\/tr)[^>]*>/g, '\n')
    .replace(/<[a-z/!][^>]*>/gi, '')
    .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => ENT[e]);
}
// 比對用：去掉反引號，把連續空白縮成一個
const norm = s => String(s).replace(/`/g, '').replace(/\s+/g, ' ').trim();

// ---- anim、tree、timeline：座標圖。同一個高度的東西排成一列，由左到右 ----
const DRAWN = new Set(['anim', 'tree', 'timeline']);
const itemName = it => [it?.label, it?.sub && `（${it.sub}）`].filter(Boolean).join('');
/** 箭頭和變化要說得出是哪一個：「PID 1 的 tasks」。框沒有字時，用框裡最上面的字當名字 */
function fullName(items, id) {
  const it = items[id]; if (!it) return '';
  const inside = (x, b) => b.shape === 'box' && x !== b && x.x >= b.x - b.w / 2 && x.x <= b.x + b.w / 2 && x.y >= b.y - b.h / 2 && x.y <= b.y + b.h / 2 && !(x.w >= b.w);
  const all = Object.values(items), named = all.filter(x => x.shape !== 'vline' && itemName(x));
  const area = b => b.w * b.h;
  const boxes = x => all.filter(b => inside(x, b)).sort((a, b) => area(a) - area(b));
  // 框裡最上面、最左邊的字當標題。同一列並排好幾個、又沒有靠左的字，就是格子，沒有標題，改看左邊有沒有列名
  const title = b => {
    if (itemName(b)) return itemName(b);
    const inner = named.filter(x => inside(x, b)).sort((p, q) => p.y - q.y || p.x - q.x);
    const top = inner.filter(x => x.y - inner[0].y <= 14).sort((p, q) => p.x - q.x);
    if (top.length === 1 || (top[0]?.anchor === 'start' && !top.slice(1).some(x => x.anchor === 'start'))) return itemName(top[0]);
    const left = named.filter(x => x.shape !== 'box' && !boxes(x).length && x.x < b.x - b.w / 2 && Math.abs(x.y - b.y) <= 14 && b.x - b.w / 2 - x.x <= 120).sort((p, q) => q.x - p.x)[0];
    return itemName(left);
  };
  const own = itemName(it), owner = boxes(it).map(title).find(Boolean) || '';
  if (own) return owner && owner !== own ? `${owner} 的 ${own}` : own;
  if (it.shape === 'box' && title(it)) return title(it);
  if (owner) return owner;
  const held = it.shape === 'box' ? named.filter(x => inside(x, it)).sort((p, q) => p.y - q.y || p.x - q.x).slice(0, 3).map(itemName) : [];
  if (held.length) return `裝著「${held.join('、')}」的框`;
  const near = named.map(x => [Math.hypot(x.x - it.x, x.y - it.y), x]).sort((p, q) => p[0] - q[0])[0];
  return near && near[0] <= 70 ? `「${itemName(near[1])}」旁的點` : '沒有標字的點';
}
const shown = it => it.shape !== 'vline' && !!(it.label || it.sub);

function layoutText(items, hidden) {
  const list = Object.entries(items).filter(([id, it]) => !hidden.has(id) && shown(it)).map(([id, it]) => ({ id, ...it })).sort((a, b) => a.y - b.y || a.x - b.x);
  const times = n => list.filter(x => itemName(x) === n).length;
  const rows = [];
  for (const it of list) { const r = rows.at(-1); if (r && it.y - r[0].y <= 14) r.push(it); else rows.push([it]); }
  return rows.map(r => r.sort((a, b) => a.x - b.x).map(it => (times(itemName(it)) > 1 ? fullName(items, it.id) : itemName(it))).join('、'));
}
const edgeName = (items, e) => `${fullName(items, e.from)} → ${fullName(items, e.to)}${e.label ? `：${e.label}` : ''}`;
const edgeText = (f, items, hidden) => Object.entries(f.edges || {}).filter(([id, e]) => ![id, e.from, e.to].some(x => hidden.has(x)))
  .map(([, e]) => edgeName(items, e));

/** 動畫每一步的旁白、對應的程式碼，以及哪些標示變了 */
function stepsText(f, items, hidden) {
  return f.steps.map((st, i) => {
    const diff = [];
    for (const [id, patch] of Object.entries(st.set || {})) {
      if (!items[id]) continue;
      const old = itemName(items[id]), before = fullName(items, id); items[id] = { ...items[id], ...patch };
      if (itemName(items[id]) !== old && shown(items[id]) && !hidden.has(id)) diff.push(old ? `${before} 變成 ${itemName(items[id])}` : `出現 ${fullName(items, id)}`);
    }
    for (const id of st.hide || []) { if (!hidden.has(id) && items[id] && shown(items[id])) diff.push(`${fullName(items, id)} 消失`); if (!hidden.has(id) && f.edges?.[id]) diff.push(`箭頭消失 ${edgeName(items, f.edges[id])}`); hidden.add(id); }
    for (const id of st.show || []) {
      if (hidden.has(id) && items[id] && shown(items[id])) diff.push(`出現 ${fullName(items, id)}`);
      hidden.delete(id);
      const e = f.edges?.[id]; if (e) diff.push(`出現箭頭 ${edgeName(items, e)}`);
    }
    const code = Number.isInteger(st.line) && f.code?.lines?.[st.line];
    return `第 ${i + 1} 步：${st.say}${code ? `\n  程式碼：${code.replace(/\s+/g, ' ').trim()}` : ''}${diff.length ? `\n  畫面：${diff.join('；')}` : ''}`;
  });
}

function drawnText(f) {
  const items = { ...f.items }, hidden = new Set(f.hidden || []), out = [];
  if (f.alt) out.push(f.alt);
  const rows = layoutText(items, hidden), edges = edgeText(f, items, hidden);
  if (rows.length) out.push(f.type === 'anim' ? '一開始的畫面（由上到下，每列由左到右）：' : f.type === 'timeline' ? '由上到下是各列，每列由左到右是時間先後：' : '圖上的內容（由上到下，每列由左到右）：', ...rows);
  if (edges.length) out.push('箭頭：', ...edges);
  if (f.type === 'anim') { if (f.code?.cite) out.push(`程式碼出處：${f.code.cite}`); out.push(...stepsText(f, items, hidden)); }
  if (f.legend) out.push(strip(f.legend));
  return out;
}

const svgLabels = f => [...String(f.svg).matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => strip(m[1]).trim()).filter(Boolean);

function figText(f) {
  const out = [f.type === 'anim' ? `【動畫】${f.title || ''}（共 ${f.steps.length} 步）` : `【圖表】${f.title || f.name || ''}`];
  if (DRAWN.has(f.type)) out.push(...drawnText(f));
  else if (f.type === 'svg') out.push(strip((f.svg.match(/aria-label="([^"]*)"/) || [])[1]), `圖上的文字：${svgLabels(f).join('、')}`);
  if (f.type === 'table') {
    out.push(f.cols.map(strip).join(' | '));
    for (const r of f.rows) out.push(r.cells.map(strip).join(' | '));
  } else if (f.type === 'memory') {
    for (const st of f.states || [f]) {
      if (st.name) out.push(`狀態：${strip(st.name)}`);
      out.push(st.regions.map(r => strip(r.label) + (r.sub ? `（${strip(r.sub)}）` : '')).join('、'));
      const at = id => { const [rid, end] = String(id ?? '').split(':'); const r = st.regions.find(x => x.id === rid); return r ? strip(r.label) + (end ? ' 的結尾' : '') : ''; };
      for (const p of st.ptrs || []) out.push(strip(p.label) + (at(p.at) ? `（指向 ${at(p.at)}）` : ''));
      for (const p of st.spans || []) out.push(strip(p.label) + (at(p.from) ? `（範圍 ${at(p.from)}${p.to !== p.from && at(p.to) ? ` 到 ${at(p.to)}` : ''}）` : ''));
      if (st.note) out.push(strip(st.note));
    }
  } else if (f.type === 'struct') {
    for (const s of f.structs || [f]) {
      if (s !== f && s.name) out.push(`〈${strip(s.name)}〉`);
      for (const x of s.fields) out.push(x.gap != null ? `… ${x.gap === true ? '' : strip(x.gap)}`.trim() : [x.name, x.type, x.val, x.note].filter(v => v != null).map(strip).join(' '));
    }
  } else if (f.type === 'chain') {
    for (const it of f.items) out.push([it.fn, it.file, it.note].filter(Boolean).map(strip).join(' '));
  } else if (f.type === 'flow') {
    const name = Object.fromEntries(f.nodes.map(n => [n.id, n.label]));
    for (const n of f.nodes) out.push(strip(n.label) + (n.sub ? `（${strip(n.sub)}）` : ''));
    for (const e of f.edges || []) out.push(`${name[e.from]} → ${name[e.to]}${e.label ? `：${strip(e.label)}` : ''}`);
  } else if (f.type === 'queue') {
    out.push(f.slots.map((s, i) => `[${s.idx ?? i}] ${strip(s.label)}`).join('、'));
    for (const p of f.ptrs || []) { const s = f.slots[p.at] || f.slots.find(x => x.id === p.at); out.push(strip(p.label) + (s ? `（指向 ${strip(s.label)}）` : '')); }
  }
  if (f.caption) out.push(strip(f.caption));
  return out.join('\n');
}

function blockText(b) {
  if (b.type === 'p') return strip(b.html);
  if (b.type === 'code') {
    const lines = b.lines.map(l => (l.gap ? `… 略過 ${l.gap} 行` : `${l.n}: ${l.t}${l.off ? '   // 這個組態不會編進去' : ''}`));
    return `【程式碼】${b.file}${b.title && b.title !== b.file ? `（${strip(b.title)}）` : ''}\n${lines.join('\n')}${b.note ? `\n${strip(b.note)}` : ''}`;
  }
  if (b.type === 'fig') return figText(b.fig);
  if (b.type === 'aside') return `【${b.title || '補充'}】${strip(b.html)}${b.limit ? `\n${strip(b.limit)}` : ''}`;
  if (b.type === 'conclude') return `【結果】${strip(b.html)}${b.proof ? `\n實測：${strip(b.proof)}` : ''}`;
  return '';
}

function sectionText(s) {
  const head = [`小節：${s.title}`];
  if (s.goal) head.push(`目標：${strip(s.goal)}`);
  if (s.problem) head.push(`問題：${strip(s.problem)}`);
  const body = s.blocks.map((b, i) => {
    const t = blockText(b);
    return t ? `〔${i + 1}〕\n${t}` : '';
  });
  return [...head, ...body].filter(Boolean).join('\n\n');
}

/** 圖裡可以單獨標示的部分：{ label, ref }（頁面上的 data-ref）、{ label, row }（表格列）或 { label, text }（svg 文字） */
function figParts(f) {
  const list = (xs, name) => (xs || []).filter(x => x.id).map(x => ({ label: norm(strip(name(x))), ref: x.id }));
  const labeled = x => [x.label, x.sub].filter(Boolean).join(' ');
  if (DRAWN.has(f.type)) {
    const names = new Map(Object.entries(f.items).map(([id, it]) => [id, [labeled(it)]]));
    for (const st of f.steps || []) for (const [id, p] of Object.entries(st.set || {})) if (p.label || p.sub) names.get(id)?.push(labeled({ ...f.items[id], ...p }));
    return [...names].map(([id, ls]) => ({ label: norm([...new Set(ls)].filter(Boolean).join(' / ')), ref: `${f.id}-${id}` })).filter(x => x.label);
  }
  if (f.type === 'svg') return svgLabels(f).map(text => ({ label: norm(text), text }));
  if (f.type === 'table') return f.rows.map((r, row) => ({ label: norm(r.cells.map(strip).join(' ')), row }));
  if (f.type === 'chain') return list(f.items, x => x.fn);
  if (f.type === 'struct') return (f.structs || [f]).flatMap(s => list(s.fields, x => x.name || ''));
  if (f.type === 'flow') return list(f.nodes, labeled);
  if (f.type === 'queue') return [...list(f.slots, x => x.label), ...list(f.ptrs, x => x.label)];
  if (f.type === 'memory') {
    const seen = new Map();
    for (const st of f.states || [f]) for (const x of list([...st.regions, ...(st.ptrs || []), ...(st.spans || [])], labeled)) seen.set(x.ref, x);
    return [...seen.values()];
  }
  return [];
}

/** 用圖上的字找要標的部分：先找整個相同的，再找包含的；最多 6 個。找不到是空陣列 */
function findParts(f, text) {
  const want = norm(text).toLowerCase(), parts = figParts(f);
  if (!want) return [];
  const same = parts.filter(p => p.label.toLowerCase().split(' / ').includes(want));
  return (same.length ? same : parts.filter(p => p.label.toLowerCase().includes(want))).slice(0, 6);
}

/** 動畫的這些部分在哪幾步看得到（有一個看得到就算） */
function stepsShowing(f, parts) {
  const ids = parts.map(p => p.ref.slice(f.id.length + 1)), hidden = new Set(f.hidden || []);
  return f.steps.flatMap((st, i) => {
    for (const id of st.hide || []) hidden.add(id);
    for (const id of st.show || []) hidden.delete(id);
    return ids.some(id => !hidden.has(id)) ? [i + 1] : [];
  });
}

// 把教材編號〔k〕與可選的程式碼行號轉成畫面標示目標。
// fig：動畫的第幾步（step，到 until 為止依序播放），或圖上的字（part）
function pointTarget(s, k, from, to, fig = {}) {
  if (!s || !Number.isInteger(k) || k < 1 || k > s.blocks.length) return null;
  const idx = k - 1, b = s.blocks[idx];
  if (!blockText(b)) return null;
  let nth = 0;
  for (let i = 0; i < idx; i++) if (s.blocks[i].type === b.type) nth++;
  const text = b.type === 'p' ? norm(strip(b.html)).slice(0, 40) : '';
  let lines = null;
  if (b.type === 'code' && Number.isInteger(from)) {
    const end = to == null ? from : to;
    if (Number.isInteger(end)) {
      const lo = Math.min(from, end), hi = Math.max(from, end);
      if (b.lines.some(l => !l.gap && l.n >= lo && l.n <= hi)) lines = [lo, hi];
    }
  }
  const target = { type: b.type, nth, text, lines };
  if (b.type !== 'fig') return target;
  const steps = b.fig.type === 'anim' ? b.fig.steps.length : 0;
  if (steps && Number.isInteger(fig.step)) {
    if (fig.step < 1 || fig.step > steps) return null;
    Object.assign(target, { step: fig.step, steps });
    if (Number.isInteger(fig.until) && fig.until > fig.step) target.until = Math.min(fig.until, steps);
  }
  if (fig.part != null) { const parts = findParts(b.fig, fig.part); if (!parts.length) return null; target.parts = parts; }
  return target;
}

// 題目的 evidence 在哪些區塊：依教材順序，最多 3 處。程式碼對得到單一行時只標那一行
function evidencePoints(s, evidence) {
  const texts = s.blocks.map(b => norm(blockText(b))), found = new Map(), steps = new Map();
  for (const e of (evidence || []).map(norm)) {
    const i = texts.findIndex(t => t.includes(e));
    if (i < 0) continue;
    const b = s.blocks[i];
    const hit = b.type === 'code' ? b.lines.filter(l => !l.gap && norm(l.t).includes(e)) : [];
    // 依據是動畫某一步的旁白時，直接停在那一步
    const step = b.type === 'fig' && b.fig.type === 'anim' ? b.fig.steps.findIndex(st => norm(st.say).includes(e)) + 1 : 0;
    if (step && !steps.has(i)) steps.set(i, step);
    found.set(i, [...(found.get(i) || []), hit.length === 1 ? hit[0].n : null]);
  }
  return [...found].sort((a, b) => a[0] - b[0]).slice(0, 3).map(([i, lines]) => (
    lines.includes(null) ? { block: i + 1, ...(steps.has(i) && { step: steps.get(i) }) } : { block: i + 1, from: Math.min(...lines), to: Math.max(...lines) }));
}

function conclusion(s) {
  const c = s.blocks.find(b => b.type === 'conclude');
  return c ? strip(c.html) : '';
}

const RECAP = 260; // 每一節的術語說明最多幾個字，指令才不會越來越長
/** 前面幾節的重點：一句結果，加上最多 4 句說明術語的原文。vocab 是題庫的術語表，每個術語只在第一次講到它的那一節說明 */
function recap(sections, vocab = []) {
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const terms = vocab.map(t => { const w = `(?<![A-Za-z0-9_])${esc(t)}(?![A-Za-z0-9_])`; return { t, said: new RegExp(w), defined: new RegExp(`${w}(\\(\\))? ?(（[^）]{4,}|是|讓|會|只|負責|代表|的意思)|（${esc(t)}）`) }; });
  let left = terms;
  // 下定義的句子（「VHE（…）讓…」）優先；開頭要靠上一句才懂的排後面
  const score = x => left.reduce((n, k) => n + (k.defined.test(x) ? 3 : k.said.test(x) ? 1 : 0), 0) - (/^(它|這|那|所以|反過來|但)/.test(x) ? 1 : 0);
  return sections.map((s, i) => {
    const text = [s.problem, ...s.blocks.filter(b => b.type === 'p').map(b => b.html)].map(h => norm(strip(h))).join('\n');
    const lines = text.split(/(?<=[。？！])|\n/).map(x => x.trim()).filter(x => x.length >= 10 && x.length <= 110 && !x.endsWith('？'));
    const picked = new Set();
    for (let room = RECAP; picked.size < 4;) {
      const [n, best] = lines.filter(x => !picked.has(x) && x.length <= room).map(x => [score(x), x]).sort((p, q) => q[0] - p[0])[0] || [0];
      if (n < 1) break;
      picked.add(best); room -= best.length; left = left.filter(k => !k.said.test(best));
    }
    left = left.filter(k => !k.said.test(text)); // 這一節講過了，後面的節不用再解釋
    return `- 第 ${i + 1} 節「${s.title}」：${norm(conclusion(s))}${picked.size ? `\n  術語：${lines.filter(x => picked.has(x)).map(x => x.replace(/：$/, '。')).join('')}` : ''}`;
  }).join('\n');
}

export { extractData, strip, norm, sectionText, recap, figParts, stepsShowing, pointTarget, evidencePoints, conclusion };
