# code-story generator API

Contents: [series.json](#seriesjson) · [project and chapter](#project-and-chapter) · [blocks](#blocks) ·
[code](#code) · [figures](#figures) · [linking words, code and figures](#linking-words-code-and-figures) ·
[validation](#what-emit-checks) · [build and check](#build-and-check)

## series.json

One per topic folder. It is the outline the user approves; `emit()` writes back `status`, `minutes` and
`conclusions` for the chapter it builds.

```json
{
  "title": "series title",
  "subtitle": "one line under the title",
  "gist": "the whole series in one plain sentence",
  "intro": "<p>optional HTML: what the series covers, which example it follows and why</p>",
  "variant": "which source version / config the text describes (shown in every footer)",
  "map": { "type": "flow", "id": "map", "nodes": [ { "id": "x", "label": "…", "kind": "hook", "col": 1, "row": 1, "ch": 1 } ], "edges": [] },
  "chapters": [
    { "n": 1, "slug": "ascii-words", "title": "chapter title", "goal": "本回總目標 in one sentence", "done": "the state of the world when the chapter is finished", "status": "planned" }
  ]
}
```

- `goal` and `done` are required to emit a chapter (one goal per chapter). Older outlines with `question`/`answer`
  still load, but their chapters fail `emit()` and `check.js` until they get `goal`/`done`.
- `slug` is lowercase ASCII joined by `-`; the page is `NN-slug.html` (`01-ascii-words.html`).
- A `map` node with `ch: n` links to that chapter; chapters not yet written are drawn faded and are not clickable.

## project and chapter

```js
const S = require('<absolute path of the skill>/scripts/story-lib.js');
const P = S.project({ root: '<repo root>', config: '<root>/.config', flags: { NAME: 1 } });  // same as code-walkthrough
P.chapter({ series: __dirname + '/series.json', n: 1 })
  .recall('上回說到…')          // required from chapter 2 on
  .section('the goal in plain words', { goal: '目標: the world after this step', problem: '問題: have / missing / why' })
    .p('…').code({…}).fig({…}).aside('…', {kind: 'deep'}).conclude('結果…', { proof: '實測值' })
  .section('…') …
  .verify('驗收: GDB / log / output showing the chapter goal reached')   // required
  .next('下回預告…')            // required except on the last chapter
  .emit();
```

`flags` follow code-walkthrough's rule: only names whose value you checked. Without `.config` or flags nothing is greyed
(unknown `#if` blocks are never greyed); say so in `series.json` `variant`. Source files are read as UTF-8 by default
(`encoding: 'latin1'` for mixed-encoding firmware trees).

## Blocks

| call | what it renders | options |
|---|---|---|
| `p(html, {cite, walk})` | a paragraph | `cite`: `[file, substring, approxLine?]` or a list; `walk`: `{href, label}` link to a code-walkthrough step |
| `code({...})` | a source block, see below | |
| `fig({...})` | a figure, see below | `walk` |
| `section(title, {goal, problem, lead})` | a section header with the fixed 目標／問題 box | `goal`, `problem` required; `title` must name the goal (no `fn(`, `a_b` identifier, file name, `<code>`, trailing ？) |
| `aside(html, {kind, title, limit})` | a box | `kind`: `analogy` (needs `limit`: where the comparison stops being true), `note`, `warn`, `think`, `deep` (「進階（可跳過）」, collapsed `<details>`; any aside titled 進階 must use it) |
| `conclude(html, {proof, cite})` | the section's 結果 | exactly one per section, and it is the section's last block; `proof` required: the measured value, or `未確認：<how to check>` |
| `verify(html, {fig})` | the chapter's 驗收 box, before the recap | required: the measurement that shows `done` is true; `fig`: optional figure (e.g. a `struct` of registers before/after); `data-ref` spans in `html` may point at its elements |

HTML in text may use `<code>`, `<b>`, and the linking spans below. Escape `<`, `>` and `&` in C expressions
(`rq-&gt;xdp_prog`, `&amp;key`).

## code

```js
.code({
  file: 'drivers/net/virtio_net.c',                 // relative to root
  fn: 'static struct sk_buff *receive_small(',      // substring of the function's first line (unique, or add near)
  near: 1946,                                       // optional: pick the occurrence nearest this line
  end: '…',                                         // optional: substring of the last line when braces can't be matched
  from: 'if (unlikely(vi->xdp_enabled)) {',         // optional window inside the function
  to: 'skb = receive_small_build_skb(',
  toNear: 1990,                                     // optional: which "to" line when the text repeats (e.g. a bare `}`)
  skip: [['if (eth_type_vlan(', 'skip_taps:']],     // shown as "⋯ 略過 N 行"; [from, to, fromNear?, toNear?] when a bound repeats (`#else`)
  focus: {                                           // highlighted lines, tagged with the key
    prog: 'xdp_prog = rcu_dereference(rq->xdp_prog);',
    run:  { has: 'sch_ret = tcx_run(entry, skb, true);', refs: ['fig-elem-id'], state: 'figId:stateName', near: 4705 },
  },
  title: 'optional header (default: the fn line)', note: 'optional HTML under the block',
})
```

- All substrings must occur once inside the function, or you pass `near`. Errors name the line numbers found.
- At most 45 lines may be shown. A focus line must be shown and must not be in a greyed `#if` block.
- The page header shows `file:firstLine`; the reader never sees a line number you typed.

## Figures

Every figure has `type`, `id`, optional `title` and `caption`. Every element the reader may point at has an `id`.
Classes (`cls`) shared by memory regions, queue slots, struct fields, table rows and chain items:
`head data meta free tail info hot ok bad dim`. Use them for meaning: `data` the payload, `meta` metadata/side info,
`head`/`tail` spare room, `info` reserved or bookkeeping, `hot` what this step changes, `ok`/`bad` outcomes, `dim` not
reached.

### memory — a strip of memory with pointers (the workhorse)

```js
{ type: 'memory', id: 'buf', title: '…',
  regions: [ { id: 'm-head', label: 'headroom', sub: '256 B', w: 8, cls: 'head' }, … ],   // left = low address; w = relative width
  ptrs:    [ { id: 'm-data', label: 'data', at: 'm-pkt' }, { id: 'm-end', label: 'data_end', at: 'm-pkt:end', side: 'top' } ],
  spans:   [ { id: 'm-hr', label: 'headroom 256 B', from: 'm-frame', to: 'm-vnet', side: 'bottom' } ] }
```

- `at: 'region'` points at the region's start, `'region:end'` at its end. Pointers at the same address share one label
  (`data_meta = data`). Labels stack automatically; widths have a floor so short regions stay readable.
- **Before/after**: give `states: [{ name, note, regions, ptrs, spans }, …]` instead. The reader gets one button per
  state; `note` is shown under the strip. Keep ids stable across states so highlighting follows an element.

### flow — boxes and arrows on a grid

```js
{ type: 'flow', id: 'fork', nodes: [ { id, label, sub, kind, col, row, span?, href?, ch? } ],
  edges: [ { from, to, kind, label?, route?: 'hv'|'vh', dashed?, id? } ] }
```

Node `kind`: `code` (a function), `hook` (where a user-supplied program/callback runs: purple with a badge), `hw`
(device), `mem` (a buffer or table), `stack` (a big subsystem), `ok`/`bad` (outcomes), `note` (dashed: a switch,
condition or concept). Edge `kind`: `call`, `data`, `pass`, `drop`, `redirect`, `back` (dashed). `route` bends the
arrow once (horizontal-then-vertical or the reverse). Lay out rows top→down in time order.

### chain — a call chain

`{ type: 'chain', id, items: [ { id, fn: 'name()', file?, depth, note?, cls? } ] }` — depth indents; mark the
function the chapter is about with `cls: 'hot'`.

### struct — fields of one or more structures (or registers)

`{ type: 'struct', id, name: 'struct x', fields: [ { id, name, type?, val?, note?, cls? } | { gap: 'text' } ] }`, or
`structs: [{ name, fields }, …]` for several cards side by side.

### table

`{ type: 'table', id, cols: ['…'], rows: [ { id?, cells: ['html', …], cls? } ] }` — verdict tables, comparisons.

### queue — slots in a row, optional ring

`{ type: 'queue', id, slots: [ { id, label, cls?, idx? } ], ptrs: [ { id, label, at: slotIndex } ], ring?: true }`

### svg — escape hatch

`{ type: 'svg', id, svg: '<svg viewBox=…>…</svg>' }` — colours only through `var(--…)` tokens (hex is rejected so
dark mode works); give pointable elements `data-ref="id"`.

## Linking words, code and figures

- `focus: { k: { has, refs: ['id', …] } }` — hovering (or tapping) that code line lights those figure elements, and
  hovering the elements lights the line.
- `<span data-ref="id">word</span>` in any text does the same (use the `r(id, html)` helper pattern in generators).
- `state: 'figId:stateName'` on a focus line, or `<span data-state="figId:stateName">`, previews that state of a
  memory figure while hovered; tapping keeps it.
- Refs and states resolve **within the same section**; `emit()` fails on any that point nowhere.

## What emit() checks

Sections exist; each ends with exactly one `conclude`; the goal-first rules (`storyErrors`: chapter goal/done/verify,
section goal/problem, result proof, goal titles); chapter 2+ has `recall`; all but the last have `next`; every
ref/state resolves; figure data is well formed; code substrings resolve uniquely; at most 45 shown lines; focus lines
not greyed; cites resolve. Each block method throws on an option it does not read (`aside` takes no `cite`):
the option would otherwise vanish without a trace. It prints `sections / code / figs / ~minutes` and a note outside 8–25 minutes.

## Build and check

```
node <skill>/scripts/build.js <topicDir>            # all ch*.js, then neighbours, index.html, check.js
node <skill>/scripts/build.js <topicDir> ch03.js    # one chapter (+ neighbours whose links changed)
node <skill>/scripts/check.js <topicDir>            # after the source tree moved on
```

`check.js` also reports every goal-first rule a page breaks (pages written before the rules fail until rewritten).

Page URLs: `?main` removes every deep aside (check that the main line still reads complete); `?only=s2,verify,recap` shows just those parts (handy for sharing one section or headless screenshots);
`#s3` jumps to section 3.
