---
name: code-walkthrough
description: Turn a code path into interactive step-through HTML pages for learning how code works — who-talks-to-whom diagrams, data-structure pictures, the real source line, and Feynman layers (one plain sentence → real names → exact details). Use when the user wants to SEE or learn a flow rather than read text — "把這段 code 做成可以一步一步看的 HTML", "視覺化這個 flow", "做一份 walkthrough", "先給我概括", "把 X 展開", "codeviz", "step through this function" — or to add, expand, regenerate or check a walkthrough. Not for plain text explanations (use explain), TraceNotes trees, or log charts. Works on C firmware and kernel code, incl. #if variants and multi-core or host/device flows.
---

# Code walkthrough

Produce self-contained HTML pages that let someone step forward and backward through one concrete scenario of a code
path. Each step explains one meaningful behavior: what condition enabled it, what changed, and what that change makes
possible next. A diagram shows who talks to whom and where the data lives; a data-structure panel shows the shape of the
data (queue, list, tree, memory layout); the real source shows the line; detail pages add tables of the exact state. The
goal is for the reader to predict the code's behavior, not merely recognize lines. Every point is taught Feynman-style:
first one simple true sentence, then the real names and mechanism, then the exact details — the reader picks the depth
(淺/中/深). The pictures must explain on their
own: a reader should tell a memory window from a controller, and see a list's pointers, before reading any label.

The pages are worth making because they are **trustworthy**: line numbers are verified against the source when the page
is generated, and on detail pages the state shown is produced by running a small port of the logic, not written by
hand. Every step carries a badge saying how far to trust it. A page that looks authoritative but is wrong teaches the
wrong thing, so most of this skill is about keeping that guarantee.

## What is bundled

- `scripts/gen-lib.js` — the generator library: verifies anchors, greys `#if` blocks (flag table and/or Linux
  `.config`), validates diagrams and ds snapshots, records steps, resolves drill links, emits the HTML. `dsWalk()`
  turns the port's own objects into list/tree/graph pictures.
- `scripts/build.js` — runs a topic's generators in order (from its `build.json`) and checks every page; `--notes`
  also writes the 淺 layer of all pages as one Markdown outline.
- `scripts/check.js` — checks emitted pages: structure, ask/answer, diagram ids, links and drills, stale source/.config,
  Feynman layers (incl. whether a drill lands on a step that says the same thing), and that every `cite` still holds.
- `assets/viewer.template.html` — the fixed viewer. It is data-driven; a new topic never needs a viewer change.
- `examples/ringbuf/` — a complete small detail page (`ringbuf.c`, `project.js`, `layout.js`, `gen.js`): a ring
  diagram and tables built from the same state. Read `gen.js` before writing your first generator.
- `examples/klist/` — a `ds` panel: an intrusive (`list_head`) list drawn by `dsWalk` from the port's objects, plus a
  `memory` layout that shows `container_of`. Read it before drawing any pointer structure or memory layout.
- `references/api.md` — the generator API: page kinds, panels (diagram with box kinds and fields, ds, grid, kv), snapshot formats, exec badges,
  ask/answer, drill, Kconfig. Read it when writing a generator.
- `references/teaching.md` — behavior-sized steps, a persistent data story, causal wording, which picture answers
  which question (box kinds, ds shapes, tables), intro pages. Read it before designing the scenario or revising a page for readability.

Requires Node.js. No other dependency, no network. Nothing in the source tree is built or run.

## Ground rules

- **Source stays local.** The pages embed source code. Write them to the local disk only; never publish them as an
  Artifact, upload them, or paste them into an external service. Company source is the normal case for this skill.
- **Read-only on the source tree.** Generators and pages go in a `codeviz/<topic>/` folder beside the repository (or
  wherever the user says), never inside it.
- **Write page text in the user's language.** The viewer's own buttons are in Traditional Chinese.

## Two tiers

| Tier | Pages | How they are made | Cost |
|---|---|---|---|
| **Overview (default)** | `intro.html` (mental model) + `overview.html` (the whole path) | `narr`/`concept` steps, diagram only, anchors verified; read the key functions on the path, not every line | low |
| **Detail (on demand)** | one drill-down page per expanded step | port the logic, execute it at toy scale, `run`/`model` steps; diagram on top, tables below | high |

**Pick the tier from the user's words; do not ask a CLI-style question.** "先給我概括", "大概怎麼運作", "帶我入門", a
first request about an unfamiliar subsystem → overview tier. "把 X 展開", "X 到底怎麼更新", "我要看 Y 的值怎麼變",
naming one mechanism → a detail page for X only (add the overview tier first if the topic has none and the path is
long). When the user names one short function, a single detail page is enough. The detail tier adds to the overview
tier; it never replaces it.

## Workflow

### 1. Agree on the scenario

One topic = one concrete scenario. Settle (or decide and state):

- which path, where it starts and ends, and the question the reader should be able to answer at the end
- what is out of scope (error paths, other variants) — listed on the page, not silently dropped
- one item to follow through the scenario, with a stable name (command A, data B)
- the **gist**: the whole scenario in one plain sentence (no identifiers). If you cannot write it, you do not yet
  understand the path well enough to draw it. Then write the one-sentence `simple` of every step and read them in order
  as a story before writing anything deeper (`references/teaching.md`, "Simple first, then deeper").

### 2. Establish which code is actually compiled

Find out which `#if` variant the target build uses and check each flag on the path rather than assuming. For Linux,
point `project({config})` at the `.config` of the build being explained: `=y`, `=m` and `is not set` become known
values and `IS_ENABLED()`/`IS_BUILTIN()`/`IS_MODULE()` are evaluated. For other code, record each checked flag in the
`flags` table. A name you did not check stays unknown and its blocks stay un-greyed, which is honest. Never add a flag
by guess to make the code panel look tidier. Without a `.config`, say so in the project comment and in `variant`.

### 3. Draw the map once: `layout.js`

Every page of a topic shares one diagram layout in `codeviz/<topic>/layout.js`: boxes (nestable, optional value line),
rings (circular buffers) and links (transactions with a fixed `kind`: call, mem-r/w, mmio-r/w, cfg-r/w, dma-r/w, irq,
signal). **Every box gets a `kind`** — `code` (software that runs), `hw` (a hardware engine), `mem` (memory or an
address window), `regs` / `struct` (with `fields`: offset · name · value rows), `bus`, `group` (a physical boundary) —
nested the way the real thing is: a BAR is a `mem` window holding `regs` tables, not a box beside the controller. Each
kind has its own shape, so the map reads before its labels do. Positions are coarse grid cells (12 columns at the top level);
the viewer computes coordinates — never write pixels or SVG. Align rows so most links are straight lines, and use
`off`/`offTo`/`route` only to untangle a crossing. A page may hide elements with `show` (they are drawn as faint
ghosts) but never moves them. Render one throwaway page and look at it before writing the generators.

### 4. Overview tier: intro + overview

- **Intro page** (`kind: 'intro'`): answers "who are the actors, where does the data live, who notifies whom, and
  how?". Introduce one element or one transaction kind per step on the shared map (`exec: 'concept'`, no anchor
  needed). An optional single `kv` panel can be a glossary that grows step by step. End with 2–3 `ask`/`answer`
  questions that test the mental model, then link to the overview.
- **Every page** has a `gist` and every step a `simple` (layer 1) before its text (layer 2); put fine points in `deep`.
- **Overview page** (`kind: 'overview'`): the whole path as behavior-sized `narr` steps on the same map, lanes for the
  actors, each step anchored to a real line. Light up one or two links per step and focus the element (or the register
  row) that changes. Values on boxes, rows and rings are illustrative and the badges say so. No grid/kv tables; a `ds`
  panel is allowed when the path is about a data structure. Mark every step that deserves a
  detail page with `drill: {page, short, label}` — it shows as "可展開" until that page exists, then as a link.

Read the key function of each step to place its anchor and confirm the order; the overview tier does not need a
line-by-line reading of the whole path.

### 5. Detail tier: drill-down pages

When the user asks to expand a step, make one `kind: 'detail'` page for that mechanism:

- Read every function on that path in full. **Toy-scale inputs** that exercise the interesting branches (wrap-around,
  full, duplicate); keep real names.
- **Port the logic and run it.** One state object, one `snap()` that builds the diagram snapshot *and* the grid/kv
  snapshots from it — the picture and the numbers must not disagree. Execute every relevant mutation in C order and
  record a snapshot at each behavior boundary. Never hand-type state you could execute.
- **Mark trust honestly** with `exec`: `run` = computed by the port; `model` = computed by the generator from a
  specification or hardware behaviour (controller, LTSSM, DMA engine) — the page must name its basis in
  `trace({model})`; `narr` = only the anchor is verified.
- **Pictures on top, tables below** (the viewer does this; the tables are collapsible). Use the same `layout.js`, a
  `show` subset if the mechanism is local, ring snapshots for queues, values on register/struct rows, `hw`/`hr` on the
  cells touched. **When the mechanism is about a data structure, add a `ds` panel** that shows its shape — an `array`
  with head/tail, `nodes` (list/tree/graph) built with `dsWalk` from the port's own objects, a `memory` layout for
  offsets and addresses — instead of leaving it to a table. Intrusive structures (`list_head`, `rb_node`) are drawn
  with the embedded member, never node → node (see `examples/klist/`).
- **Anchor every step** as `[function, approximate line, text on that line]`; the library fails if the text is absent
  or the line is greyed. Use a distinctive piece of the statement, not a comment.
- **Three layers per step**: `simple` (one plain sentence, no identifiers), the step text (one behavior: condition →
  action → consequence with real names in `<code>`), `deep` (exact fields, edge cases, arithmetic). Introduce every
  term plain-first. An analogy only for an abstract idea, always with its `limit`. Mark inferences; do not invent
  design intent. Where an overview step drills in, the landing step's `simple` repeats the overview step's `simple`.
- **`cite` the facts in `deep`** (a table entry, a header constant, an ordering rule) as `[file, substring]`; never
  write line numbers in step text — the cite shows the line and the build re-checks it.
- **`ask` + `answer` at consequential decisions**, on the step that reveals the result, with the clue visible in the
  previous step. The answer names the controlling condition and the value on screen that gives it away. The library
  rejects an `ask` without an `answer`.
- **Give steps a `short` label** — it names the lane-strip dot and is what `drill` and `stepOf()` link to.
- **Fill in the header honestly**: `variant`, `scale` (toy values, what was shrunk), `notes` (assumptions, paths not
  covered), `model` when any step is `model`, `up` back to the overview.

Add the new generator to the front of `build.json` (drill-downs first) and rebuild: the overview's `drill` turns into a
link automatically.

### 6. Build and check

```
node <skill>/scripts/build.js codeviz/<topic>
```

`build.json` lists generators in order — **detail pages → overview → intro** — because a page resolves its links and
drills against pages already emitted. The build stops at the first failing generator (naming it), then checks every
page. A generator error about an anchor means your reading of the code and the source disagree — go back to the source;
do not loosen the anchor text until it passes. Then look at the result critically:

- Read only the gist and the `simple` sentences (淺, or `build.js --notes` for all pages at once): do they tell the
  whole story with no identifiers, and does no deeper layer contradict them? Treat the ladder and length warnings as
  review prompts: fix the sentence, do not pad it to pass.
- Walk the trace as the reader: does each step's text match what lights up and changes?
- Is each `#if` on the path greyed the way you established in step 2?
- Is anything stated as fact that you only inferred? Reword it or lower the badge.
- Does each overview step light at most one or two links? Can the reader follow the named item on the map?
- Cover the labels: can you still tell code, hardware, memory and registers apart, and see the data structure's shape?
  If two different kinds of thing look the same, fix the `kind`s or the nesting.
- Can the reader answer the opening question and one changed-input question from the pages?

Look at the pages in a headless browser (light, dark, ~375 px wide) when the layout or viewer changed; otherwise
opening them is the user's check. `vscode://` line links depend on the user's machine.

### 7. Report

Start page first (intro → overview → detail pages). Then: step counts by badge (run / model / narr / concept), what is
not covered, what is inferred or could not be verified, and anything in the code that contradicts how the flow is
usually described. **List the steps that can still be expanded** (the pending drills) so the user can pick the next one.

## Maintaining pages

- **Source changed, branch switched or `.config` changed:** run `build.js` (or `check.js`) — it reports embedded lines
  that no longer match and a changed `.config`. Anchors re-resolve by text; any that fail point at code that really
  changed. After a branch or project switch, re-check the flag table / `.config` first.
- **Expanding a step:** add a detail generator, put it at the front of `build.json`, rebuild.
- **Never edit the viewer for one topic.** If a page truly needs a new kind of panel or diagram element, add it to the
  template generally, keep old pages working, and regenerate.
- **Where pages live:** next to their generators. If the user keeps them elsewhere, copy the whole topic folder —
  links between pages are relative.
