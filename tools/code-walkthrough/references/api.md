# Generator API

Contents: [project.js](#projectjs) · [trace()](#trace) · [fn / anchors](#functions-and-anchors) ·
[panels](#panels) · [diagram](#diagram-panel) · [ds](#ds-panel) · [grid / kv](#grid-and-kv-snapshots) · [step()](#step) ·
[exec badges](#exec-badges) · [ask / answer](#ask-and-answer) · [linking and drill](#linking-pages-and-drill) ·
[build](#build) · [#if and Kconfig](#if-greying-and-kconfig) · [patterns](#patterns) · [trace format](#trace-format)

## project.js

One per source tree, in the `codeviz/` folder (topic folders under it may each have their own, or require a shared one).

```js
const lib = require('<absolute path of the skill>/scripts/gen-lib.js');
module.exports = lib.project({
  root: '<absolute path of the repository root>',
  config: '<root>/.config',                 // optional, Linux: Kconfig values of the build being explained
  flags: { _EN_FOO: 1, _LEVEL_DIE: 0 },     // only names whose value you CHECKED; these override .config
  // encoding: 'latin1' (default; never fails on mixed-encoding comments). Use 'utf8' if comments must display correctly.
});
// -> { trace, stepOf, hex, ROOT, FLAGS }
```

Put a comment above the flag table saying which build/branch it was checked for, and where the `.config` came from.

## trace()

```js
const T = trace({
  kind:    'detail',                     // 'intro' | 'overview' | 'detail' (default) — see below
  title:   'page title',
  gist:    'the whole page in one plain sentence (Feynman layer 1; no <code>)',  // required when steps have simple
  lanes:   ['Core0', 'Core1', 'NAND'],   // optional; omit for a single-actor page
  variant: 'which build / flag values this page describes',          // required
  scale:   'toy scale, values are made up: table is 8 entries ...',  // required
  model:   'NVMe Base Specification 2.x: CC.EN/CSTS.RDY handshake …', // required if any step is exec:'model'
  notes:   ['assumptions', 'paths not covered'],                      // optional, shown in the header
  up:      { href: 'overview.html', label: '回總覽' },                // optional back link
});
```

| kind | allowed panels | allowed exec | anchors |
|---|---|---|---|
| `intro` | diagram, ds, at most one kv (a glossary) | mostly concept; others allowed | optional on `concept` steps |
| `overview` | diagram, ds | run/model/narr (normally all `narr`) | required |
| `detail` | diagram, ds, grid, kv | run, model, narr | required |

All `T.*` methods return `T`, so calls chain. Violations throw when the panel or step is declared.

## Functions and anchors

```js
T.fn('post', { file: 'src/backend/Write.c', name: 'postFlashAddrInfoW()', start: 4072, end: 5175 });
T.anchors({ 'post.qsTgt': ['post', 4643, 'rmSetQsrch0Tgt ( usHaddress.u32Haddr )'] });
```

- `file` is relative to `root`. `name` is the label above the code panel. `start` is the signature line; `end` is
  brace-matched when omitted (pass it when braces are split across `#if` branches).
- A function of ≤140 lines is embedded whole; a longer one shows windows around the anchors, with "⋯ 略過 N 行".
- An anchor is `[fnKey, approxLine, text]`: the nearest line (±60) inside the function containing `text`. Generation
  fails if none is found or the line is greyed. Copy the text exactly and make it specific.

## Panels

```js
T.panel({ id: 'map',  type: 'diagram', title: '誰在跟誰講話', layout: require('./layout'), show: ['nvme', 'sq'], legend: 'html' });
T.panel({ id: 'heap', type: 'ds', title: '記憶體裡的樣子', legend: 'html' });          // arrays, memory layouts, lists/trees/graphs
T.panel({ id: 'qs',   type: 'grid', title: 'QS table', wide: true, legend: 'html shown under the panel' });
T.panel({ id: 'vars', type: 'kv', title: 'Variables' });
```

Diagram and ds panels render on top, full width, in declaration order. Grid/kv panels render below in declaration order; on a page that also has a
diagram they sit in a collapsible "資料表" section (the reader's open/closed choice is remembered per browser).
`wide: true` spans the full width (a wide kv lays out in two columns).

## Diagram panel

### layout.js (one per topic, shared by every page)

```js
module.exports = {
  boxes: [
    { id: 'host', label: 'Host', at: [0, 0], span: [7, 10] },                         // top level: 12-column grid
    { id: 'nvme', label: 'nvme driver', parent: 'host', at: [0, 3], span: [7, 1.5] }, // child: parent's units
    { id: 'ram',  label: 'RAM', parent: 'host', at: [0, 5], span: [7, 5] },
    { id: 'ssd',  label: 'NVMe SSD', at: [8, 0], span: [4, 10] },
    { id: 'db',   label: 'doorbell', parent: 'ssd', at: [0, 4], span: [4, 1], value: true }, // has a value line
    { id: 'ctrl', label: '控制器', parent: 'ssd', at: [0, 5.5], span: [4, 4.5], value: true },
  ],
  rings: [
    { id: 'sq', label: 'SQ', parent: 'ram', at: [3, 0], span: [3, 2.5], size: 4 },     // span defaults to [3, 3]
  ],
  links: [
    { id: 'ring',  from: 'nvme', to: 'db', kind: 'mmio-w', label: 'doorbell' },
    { id: 'fetch', from: 'ctrl', to: 'sq', kind: 'dma-r' },
    { id: 'msix',  from: 'ctrl', to: 'nvme', kind: 'irq', off: 0.03, offTo: 0.95 },  // L-shaped, placed by hand
  ],
};
```

- **`kind` says what a box IS** and gives it its own shape, fill and icon, so the map reads before any label does
  (see the table below). Give every box a kind; a box without one is drawn as a plain neutral box (old layouts).
- **`fields`** (on `mem`, `regs`, `struct` boxes): rows of offset · name · value drawn inside the box —
  `['0x14', 'CC']`, `['0x00', 'Device | Vendor ID', 'id']` (third item = id), `'sq_tail'` (no offset), `'… text'` (a gap
  row, e.g. `'… 0x38–0xFFF reserved'`). A row is addressable as `box.id`: in snapshot `values` and `focus`, and as a link
  end so an arrow lands on the exact register. A box with fields cannot have children.
- **Coordinates are coarse grid cells, never pixels.** Top-level elements use a 12-column grid (row height ≈ ⅔ of a
  column). A child is placed inside its parent's inner area, in units of the parent's `span`. Fractions are allowed.
- **box**: `value: true` gives it a value line (`—` until a snapshot sets one); a string is a static default.
- **ring**: `size` cells drawn as a donut, cell 0 at the top, clockwise; pointers sit outside, phase in the middle.
- **link**: the arrow points from the initiator to the target (a DMA read is device → RAM). Routing: a straight line
  when the two boxes overlap vertically or horizontally, otherwise one bend. Parallel links between the same pair
  spread out automatically. Optional: `off` (0–1, position along the overlap / along `from`'s side), `offTo` (0–1,
  along `to`'s side, bent links), `route: 'hv' | 'vh'` (which leg first on a bent link), `label` (shown when active). `verb` replaces the
  kind's own verb in that label (`verb: '系統呼叫'` instead of 函式呼叫). `legend: { code, mem, bus, call, sig, arrow, … }`
  on the layout replaces legend texts when a box or link kind means something else on this map.

| box kind | is | drawn as |
|---|---|---|
| `code` | software that runs: a driver, a kernel subsystem, a firmware task | rounded, blue tint, `</>` |
| `hw` | a hardware engine: controller, DMA engine, state machine | chip: square, warm fill, pins on the edges |
| `mem` | memory or an address window: host RAM, SRAM, a BAR window | square, teal, horizontal stripes |
| `regs` | a register block | table: offset · name · value rows |
| `struct` | a C struct instance | table: field · value rows |
| `bus` | a link or bus: PCIe, AXI, SPI | pipe: two rails |
| `group` | a physical boundary: a chip, a board, a host | dashed outline, no fill |

Model the thing as it is: a BAR is a `mem` window holding `regs` tables, not one more box next to the controller; the
controller behind it is `hw`; the queue memory the device DMAs into lives inside the host's `mem`. The legend under the
diagram lists the kinds used.

| link kind | shown as | line |
|---|---|---|
| `call` | 函式呼叫 | thin solid |
| `mem-r` / `mem-w` | CPU 讀 / 寫 RAM | solid |
| `mmio-r` / `mmio-w` | MMIO 讀 / 寫 | thick solid |
| `cfg-r` / `cfg-w` | config 讀 / 寫 | dotted |
| `dma-r` / `dma-w` | DMA 讀 / 寫 | dashed |
| `irq` | ⚡ 中斷 | dash-dot |
| `signal` | 通知 (mailbox, event, cross-core) | thin dashed |

Each kind also has its own colour, but the line style and the text label carry the meaning on their own. A legend of the
kinds used is drawn under the diagram.

`show: [ids]` on the panel limits which elements are live on this page: listed boxes/rings plus their ancestors, and
links whose both ends are live. The rest are drawn as faint ghosts in the same place, so every page shows the same map.
Without `show`, everything is live.

### Diagram snapshot

```js
P.map = {
  active: ['ring'],                     // links happening this step (highlighted, labelled); others fade. Keep it to 1–2.
  focus:  ['db', 'regs.CSTS'],          // boxes/rings/field rows this step is about (accent outline)
  values: { db: 'SQ0 tail=3', ctrl: '執行 A',        // value lines of boxes
            'regs.CC': '0x00460001 EN=1',          // a field row: text …
            'cfgsp.class': ['0x01080201', 'hr'] }, // … or [text, classes] (hw/hr outline, good/need/… fill)
  label:  { ring: 'writel(3)' },        // concrete text on an active link (optional)
  rings:  {
    sq: { cells: [['A', 'need'], ['B', 'moved hw'], null, null], ptrs: { T: 2, H: 0 } },
    cq: { cells: [['A p1', 'good'], ['p0', 'home'], ['p0', 'home'], ['p0', 'home']], ptrs: { h: 0, t: 1 }, phase: 1 },
  },
};
```

Ring cells use the grid cell format and classes below (`[text, classes]` or `null`); keep cell text to a few characters.
Values, cells, pointers and phase that differ from the previous step flash. Every id must exist in the layout and be live
on this panel — `step()` throws otherwise. With no active link, all links are drawn faint without labels.

## ds panel

Draws **data structures** — what the data looks like in memory — from a snapshot. Every item is laid out automatically
on every step from its content (never give positions); items flow left to right. Use it for queues and buffers,
linked lists (including intrusive `list_head`), trees, hash tables, any pointer structure, and memory/struct layouts.

```js
P.heap = {
  items: [
    { id: 'fifo', shape: 'array', label: 'tx_buf[]', cells: [['A', 'good'], ['B', 'good hw'], null, null],
      ptrs: { head: 0, tail: 2 },           // arrows under the cells; -1 and cells.length (one past an end) are allowed
      index: true },                        // index row: true (0..n-1, default), false, or an array of labels
    { id: 'sram', shape: 'memory', label: 'SRAM map', base: 0x20000000,          // base optional: rows show +offset
      rows: [ { id: 'vec', at: 0, size: 0x400, label: 'vector table', val: '', cls: 'good' },
              { gap: '0x400–0x1EFFF unused' },                                     // a break in the address range
              { id: 'stk', at: 0x1F000, size: 0x1000, label: 'stack', cls: 'need' } ],
      ptrs: { sp: 0x2001FF80 } },           // arrows from the right into the row holding that address
    { id: 'lst', shape: 'nodes', layout: 'list', label: 'free list', start: 'H',   // layout: list | tree | graph
      nodes: [ { id: 'H', title: 'LIST_HEAD(free)', fields: [['next', { ref: 'A.node' }], ['prev', { ref: 'A.node' }]] },
               { id: 'A', title: 'struct blk A', cls: 'need', fields: [['id', 7], ['node.next', { ref: 'H' }], ['node.prev', { ref: 'H' }, 'hw']] } ],
      vars: { pos: 'A.node', it: null } },  // local/global pointers drawn as small boxes above; null = NULL
  ],
  focus: ['lst/A', 'sram/stk'],             // an item, or item/node (nodes) / item/row id (memory)
};
```

- **nodes**: a field is `[name, value, classes]`; a value `{ ref: 'node' | 'node.group' | null }` is a pointer, drawn from
  a dot in that field to its target (`∅` for NULL). Fields named `g.x` are grouped as an **embedded struct `g`** inside
  the node; a ref `'A.node'` lands on that embedded part, not on the start of A — exactly what a `list_head` pointer
  holds (the legend then explains container_of). Layout `list` follows the `next` field (or `*.next`, or the field
  named by `next: 'fieldName'`) from `start` (default: where the first var points) and puts unreached nodes after
  the chain; `tree` uses the ref fields named in `children` (default: all refs) top-down; `graph` layers left to right
  breadth-first from the vars. Backward pointers (prev, a ring closing) run under the nodes.
- Changes against the previous step are shown automatically: a changed pointer is drawn red, a changed value or cell
  flashes, a new node flashes its outline, a moved array/memory pointer is red. `hw`/`hr` classes mark what the line
  writes/reads, as in grids.
- Keep it toy-sized: about 8 nodes or 16 cells per item. Node and item ids may not contain `.` or `/`.

### dsWalk(): draw the port's own objects

Hand-writing `nodes` invites a picture that differs from the port. Keep the port's state as plain JS objects whose
pointers are object references, and let `dsWalk` turn them into an item on every step:

```js
const { trace, dsWalk } = require('./project');
const W = dsWalk();                                   // one per generator: an object keeps its node id across steps
const H = { _id: 'items', _t: 'LIST_HEAD(items)', next: null, prev: null };
const A = { _id: 'A', _t: 'struct item A', id: 1, node: { next: null, prev: null } };
// ... port of list_add_tail mutates H.next, A.node.prev, ...
W.nodes({ id: 'list', layout: 'list', start: 'items', label: '串列',
  objects: [H, A, B, C],                              // every owner of an embedded struct must be listed
  embed: ['node'],                                    // keys that are structs embedded in their owner
  vars: { pos: A.node, it: A },                       // current function's pointer locals (null allowed)
  mark: { 'A.node.next': 'hw', B: 'need' },           // classes by node id or "node.field"
  fmt: (key, v, obj) => String(v) });                 // optional value formatting
```

Each plain object becomes a node; keys starting with `_` are hidden (`_id` id, `_t` title, `_cls` classes); `null` is a
NULL pointer; an object value is a pointer (to the embedded part when it is one); arrays of objects become `key[i]`
pointers. See `examples/klist/`.

## Grid and kv snapshots

**grid**
```js
{ cols: ['[0]', '[1]', '[2]'],                 // optional header row
  rows: [ { h: 'Haddr', c: [ ['0012', 'good', 'H'], ['—', 'home'], null ], z: 'optional note at row end' } ] }
```
A cell is `[text, classes, tag]` or `null`. `tag` is a small corner marker (a pointer name such as `H`/`T`).

| class | meaning (colour) |
|---|---|
| `home` | neutral / untouched |
| `good` | valid, present, done (green) |
| `moved` | relocated, in progress, "the current one" (blue) |
| `need` | pending, selected, needs attention (amber) |
| `bad` | error / invalid (red) |
| `ff` | unused / erased / out of range (dim) |
| `pool` | a distinct region or group (purple) |
| `hw` | add: solid outline — **written** this step |
| `hr` | add: dashed outline — **read** this step |

Cells whose text differs from the previous step flash automatically; `hw`/`hr` point at what the current line touches,
including reads that change nothing. Keep rows/columns stable across steps.

**kv** — `{ 'gHead': 3, 'u16ActiveCacheBlock': 'FB8' }`. Insertion order is display order; changed values are
highlighted. A panel with no snapshot on a step shows "（這一步還沒用到）".

## step()

```js
T.phase('② 登記 QS');                    // steps that follow belong to this phase (chips at the top jump to phases)
T.step('post.qsTgt', 'html text', {
  lane:   1,                 // index into lanes (default 0)
  exec:   'run',             // see "exec badges" (default 'run')
  short:  'QS 登記',          // lane-strip label; the link target for stepOf() and drill
  simple: 'one plain sentence: what happens, no identifiers',          // Feynman layer 1
  deep:   'html: exact fields, edge cases, arithmetic, barriers',       // Feynman layer 3 (optional)
  analogy: { text: '像…', limit: '不像的地方：…' },                     // optional, needs both
  cite:   ['path/file.c', 'exact substring', approxLine?],             // or a list of them: where a claim comes from
  ask:    'question shown first in prediction mode',
  answer: 'html: the controlling condition and the on-screen clue',   // required together with ask
  link:   { href: stepOf(file, 'short label'), label: '下一頁：…' },   // a link that always exists
  drill:  { page: 'nvme-queue.html', short: 'AQA/ASQ/ACQ', label: '建立 admin queue' },  // may be pending
  P:      snap(),            // { panelId: snapshot }; deep-copied and validated at call time
});
T.step(null, 'text', { exec: 'concept', ... });   // intro pages only: a step with no source anchor
```

`text` is HTML: `<code>` for identifiers, nothing heavier. Mutate state first, then call `step()` for the line that
made the change.

### Feynman layers

Each step is written in three layers (see `teaching.md`, "Simple first, then deeper"):

| layer | field | contains | viewer |
|---|---|---|---|
| 1 | `simple` (+ `analogy`) | one sentence in general CS words; no `<code>`, no term not yet introduced | always shown, large |
| 2 | `text` (the 2nd argument) | the real names and the mechanism: who writes, who reads, through what | shown at 中/深; folded at 淺 |
| 3 | `deep` | exact fields and values, wrap-around, ordering/barriers, arithmetic | folded at 中, open at 深 |

The page's `gist` is layer 1 for the whole page and is shown under the title. Rules, enforced by `step()`/`emit()` and
`check.js`: if any step has `simple`, every step must, and `trace({gist})` is required; `simple` and `gist` contain no
`<code>`; `deep` and `analogy` need `simple`; `analogy` needs both `text` and `limit`. A page with no layers still
builds (old pages) but `emit()` and `check.js` note it. The reader's 淺/中/深 choice (footer, or the D key) is
remembered per browser.

Notes (warnings, not errors): a `gist` longer than about 80 units or a `simple` longer than about 45 (a CJK character
or a Latin word counts 1) — a layer-1 sentence that long is usually two ideas. And the **ladder check**: on a step with
a resolved `drill`, `check.js` compares its `simple` with the `simple` of the step the drill lands on (or that page's
`gist`, whichever is closer). Below 0.3 overlap (character bigrams; matching pairs measure 0.4–0.9, unrelated ~0) it
warns and prints both sentences: the detail step should open with the idea the overview step promised, in the same
words where possible. Write the landing step's `simple` first and reuse its wording upward.

### cite: where a claim comes from

The step anchor verifies one line. Claims elsewhere in the step — usually in `deep` ("the table's last entry matches by
class", "the phase flips on wrap", a register layout from a header) — get a `cite`:

```js
cite: ['drivers/nvme/host/pci.c', 'nvmeq->cq_phase ^= 1;']                 // one
cite: [['src/fw/queue.h', '#define Q_DEPTH'], ['src/fw/queue.c', 'head = (head + 1) % Q_DEPTH;', 120]]   // several
```

- The path is relative to `project({root})`, like `fn()`. The substring must occur **exactly once** in the file, or
  pass an approximate line as the third element and the nearest occurrence wins. `step()` fails if it is not found.
- The resolved `file:line` is shown under the deepest layer ("出處：…"), so **never write line numbers in step text**:
  they go stale silently. Name the function or field; let `cite` carry the line.
- `check.js` re-reads the file: the substring on the same line passes; found elsewhere warns "moved — regenerate";
  gone fails ("the claim it backs may be out of date").
- Cite what the reader would want to verify, not every sentence: values from headers or tables, an ordering rule, a
  special case the text relies on.

## Exec badges

| exec | badge | meaning | where |
|---|---|---|---|
| `run` | 實跑 | state computed by the generator's port of this source | detail |
| `model` | 規格模型 | state computed by the generator from a spec or hardware behaviour, not ported source; `trace({model})` must name the basis | detail |
| `narr` | 敘述 | only the anchor is verified; state is narrative/illustrative | overview, detail |
| `concept` | 概念 | a concept, no source line | intro only |

The header shows the count of each.

## Ask and answer

- `ask` and `answer` go together; `step()` and `check.js` reject one without the other.
- Put them on the step that **reveals** the result. In prediction mode the viewer shows the question with the previous
  step's state, then on "下一步" shows this step and the answer, highlighted. Outside prediction mode the question and
  answer are folded under the step text.
- The answer states the controlling condition and points at the value on screen that decides it ("CQ[1] 的 phase 是
  1，cq_phase 已經翻成 0，所以不相等"). Build it from the live state (a template string), not by hand.

## Linking pages and drill

- `link: { href: stepOf(path.join(__dirname, 'x.html'), 'short'), label }` — `stepOf` reads the emitted target page
  and returns `x.html#N`; it throws if the target or the short label is missing. Use it for links that must exist.
- `drill: { page, short, label }` — "this step can be expanded". At `emit()`: if `page` exists in the same folder it
  becomes a link (and the short label must exist there); if not, the step shows "可展開：請 agent 展開「label」".
  Rebuilding after the detail page exists turns it into a link. `check.js` fails a drill whose page now exists but is
  still pending, or whose link no longer lands on the same short label.
- Pages that link to each other sit in the same folder (links are relative). The target gets a back link via `up`.

## Build

`codeviz/<topic>/build.json`:

```json
{ "generators": ["gen-nvme-queue.js", "gen-pci-enum.js", "gen-overview.js", "gen-intro.js"] }
```

`node <skill>/scripts/build.js codeviz/<topic>` runs them in order (stops at the first failure and names it), then
checks every code-walkthrough page in the folder. Order: detail pages → overview → intro.

`--notes` also writes `codeviz/<topic>/notes.md`: the 淺 layer of every page (gist, then one numbered sentence per step,
analogies with their limits) as one Markdown outline, intro → overview → detail pages. It is a review sheet: if it does
not read as a story, the layer-1 sentences need work. It quotes the pages, so it stays wherever the pages may be.

## #if greying and Kconfig

`#if / #ifdef / #ifndef / #elif / #else / #endif` are evaluated three-valued (true, false, unknown) against the known
names. An expression with an unknown name is unknown unless every value of that name gives the same result
(`KNOWN_0 && UNKNOWN` is false); unknown names inside comparisons or arithmetic are never guessed. Unknown blocks are
shown normally.

With `project({config})` the `.config` adds known names:

| .config line | becomes |
|---|---|
| `CONFIG_X=y` | `CONFIG_X` = 1, `CONFIG_X_MODULE` undefined |
| `CONFIG_X=m` | `CONFIG_X_MODULE` = 1, `CONFIG_X` undefined |
| `# CONFIG_X is not set` | `CONFIG_X` and `CONFIG_X_MODULE` undefined (`#ifdef` false, value 0) |
| `CONFIG_X=123` / `="str"` | that value (strings only answer `#ifdef`) |

A `CONFIG_` symbol that does not appear in `.config` counts as undefined (Zephyr omits symbols whose dependencies are not met; `autoconf.h` is generated from `.config`). `IS_ENABLED(X)`, `IS_BUILTIN(X)` and `IS_MODULE(X)` are
evaluated in `#if`; `IS_REACHABLE` is unknown. A C-level `if (IS_ENABLED(...))` is not greyed — mention it in `notes`
if an anchor sits in such a branch. Macros with arguments and `#define`s inside the file are not followed. The
`.config` path and hash are stamped in the page; `check.js` fails when it has changed.

## Patterns

**State + snap + st helper** (see `examples/ringbuf/gen.js`): one state object `s`, one `snap(hl)` that builds every
panel — diagram included — from `s`, and a wrapper `st(anchor, text, opts)` calling `T.step(..., { P: snap(opts.hl) })`.
Put the per-step highlights (`hw`/`hr` cells, active links, focus, link labels) in `hl`.

**Loops:** write the port as real functions with loops and call `st()` inside them, so text uses live values. Never
copy-paste steps per iteration.

**State + snap + dsWalk:** keep pointer structures as objects in the port and call `W.nodes()` inside `snap()`; build
`memory` rows from the same state (addresses from a small `addr()` helper) — see `examples/klist/gen.js`.

**Overview page:** `kind: 'overview'`, all steps `narr`, one diagram panel on the shared layout, lanes for actors, a
`drill` on each step worth a detail page. Keep a small `v` object of illustrative box values and update it at the
stage boundaries.

**Intro page:** `kind: 'intro'`, `T.step(null, …, { exec: 'concept' })` introducing one element or transaction kind per
step, an optional growing glossary kv, 2–3 `ask`/`answer` steps at the end, a `link` to the overview.

**Branches not taken:** a step on the branch condition that says why it is skipped this time is usually enough.

## Trace format

The emitted page contains `const D = {...}` (v3):

```
{ v:3, kind, title, lanes:[name]|null,
  panels:[{id,type,title,wide,legend} | {id,type:'diagram',title,legend,layout,show:[live ids]} | {id,type:'ds',title,legend}],
  fns:{ key:{ name, file, abs, lines:{lineNo:text}, off:[lineNo] } },
  steps:[{ ph, fn|null, line|null, text, lane, exec, ask, answer, link:{href,label}, drill:{page,short,label,href|null}, short, P }],
  meta:{ branch, commit, dirty:[..], generated, variant, scale, model, notes:[..], up, files:[..], config:{path,hash}|null,
         count:{run,model,narr,concept} } }
```

`require('gen-lib.js').readTrace(htmlFile)` returns it — useful for custom checks (for example comparing the table
snapshots of a migrated generator with the old page).
