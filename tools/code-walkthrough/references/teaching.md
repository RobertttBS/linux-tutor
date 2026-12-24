# Teaching code behavior

Use this guide to design or revise a walkthrough. Preserve verified source anchors and executed-state guarantees.
Make the main path understandable before offering statement-by-statement detail.

## Start with a question and one item

Choose a question about observable behavior: where a value comes from, when it becomes visible, why a consumer waits,
or what changes on the second pass. State the question in the reader's language at the start of the page.

Follow one named item through a compact location map. For example:

`source NAND → HMB slot → destination buffer → destination NAND`

Explain the intermediate store's role in this scenario. Keep data A's name, its identity tag and the location order
stable across panels. A descriptor referring to A is not another copy of A; label metadata and payload separately.
Use existing cell classes to mark current access, and a persistent text tag for identity. Color alone is insufficient;
do not give a status color a conflicting identity meaning.

Choose a second item only when it teaches something, such as whether another write overwrites A. Avoid filling the
scenario with unrelated values. At phase boundaries, say where A is now and which condition permits the next phase.

## Simple first, then deeper (Feynman ladder)

If the idea cannot be said in one simple sentence, the page is not ready to show its details. Every point — the page,
each step, each new term — starts with its simplest true version and adds complexity one layer at a time.

**Three layers per step** (`simple` → `text` → `deep`, see `api.md`):

| layer | answers | NVMe SQ/CQ example |
|---|---|---|
| 1 `simple` | what happens, in general CS words | driver 把命令放進一個 queue，SSD 做完後把結果放進另一個 queue。 |
| 2 `text` | real names, who writes and reads, through what | 命令放在 host RAM 的 SQ（一個 ring），driver 寫完把新 tail 寫進 SQ doorbell（MMIO）；SSD 用 DMA 讀走命令，結果寫進 CQ，再發 MSI-X。 |
| 3 `deep` | exact fields, edge cases, ordering, arithmetic | CQ 沒有給 driver 的 tail：driver 看 CQE 的 phase bit 是否等於 `cq_phase` 判斷新項目；head 繞回 0 時 `cq_phase` 翻轉。 |

Rules for each layer:

- **Layer 1 is one sentence a newcomer can repeat** — about 45 units at most (a CJK character or a Latin word counts
  1); longer is usually two ideas, and `check.js` notes it. General CS words are fine (queue, ring, pointer, interrupt, DMA,
  register, cache); identifiers and subsystem jargon are not, unless the term was already introduced on an earlier step
  or page. Say the behavior, not the function: "driver 通知 SSD 有新命令", not "`nvme_write_sq_db()` 被呼叫". It must
  be *true*, only less detailed — a simplification that layer 2 has to contradict is wrong, not simple.
- **Layer 2 swaps the plain words for the real names** and adds the mechanism: who writes, who reads, which transaction
  on the map, which condition. This is the old step text (condition → action → consequence).
- **Layer 3 holds what only a detail reader needs**: exact values, bit fields, wrap-around, barriers, races, unit
  conversions, why an alternative would fail. Arithmetic that used to sit in a `<details>` goes here. Not every step
  needs a layer 3; omit it rather than pad. When it states a fact the reader may want to check (a table entry, a
  header constant, an ordering rule), back it with `cite` instead of writing a line number — line numbers in prose go
  stale without anyone noticing; a cite is re-checked on every build.
- **Each layer adds, never restates.** Read layer 1, then layer 2: the second should feel like zooming in on the same
  sentence, keeping its subject and verb.

**Introduce a term plain-first.** The first time a term appears, describe it in plain words and then give the name:
"主機 RAM 裡一個放命令的環狀 queue（SQ）". After that, layer 1 of later steps may use "SQ". Do not let a name appear in
any layer before it has been introduced this way (on this page, or on the intro page for overview/detail pages).

**Analogies are allowed when the concept is abstract** (phase bit, memory barrier, refcount, RCU), not by default.
Use `analogy: {text, limit}`: the limit says where the analogy stops being true ("像郵筒旗子：有信就立起來 / 不像的地方：
旗子不會自己放下，driver 用翻轉 phase 的方式而不是清除"). An analogy without its limit plants a wrong model; the
library rejects it. Prefer a plain technical sentence when one exists.

**The tiers are the same ladder at page scale.** `gist` is layer 1 for the whole page. The intro page's gist is the
whole system in one sentence; the overview's gist is the path in one sentence; a detail page's gist covers everything
the overview steps that drill into it promised. Where a drill lands, the landing step's `simple` repeats (nearly word
for word) the `simple` of the overview step that points there, so the reader recognizes where they zoomed in from;
`check.js` warns when the two share too little. Several overview steps may drill into one detail page — each lands on
its own step, so match step to step, not every step to the one gist. Write all `gist` and `simple` sentences first,
read them in order as a story (`build.js --notes` prints exactly that), and only then write layers 2 and 3. If the
simple sentences alone do not tell the story, fix them before adding detail.

When step labels are built from variables (`放入 ${cmd}`, `qid ${q}`), keep the one-sentence versions together in one
function of the label (a table for fixed labels, a few patterns for the rest) instead of scattering them through the
port: the sentences then read as one story in the source too, and a missing one is reported by name at `emit()`.

## Size steps around behavior

Write a short sequence of behavior labels before writing the generator:

1. Locate A's storage slot.
2. Publish a descriptor referring to A.
3. Wait until A's data is ready.
4. Let the consumer fetch A.

Execute all constituent operations in source order, but record one main snapshot per behavior. Arithmetic intermediates
can appear in the step's `deep` layer. A publication, wait, branch, ownership transfer or violated invariant deserves
its own step because it changes what another actor can do. Do not group across these boundaries just to shorten a page.

Offer line-by-line stepping when the user requests it or the intermediate states are themselves the lesson.
An existing small ring-buffer example illustrates API mechanics; its statement-level granularity is not a default
requirement for every topic.

## Explain the causal chain

For each step, identify:

- Condition: what state or branch makes this action happen?
- Action: what value, relationship or ownership changes?
- Consequence: what becomes available, safe or eligible next?

Connect these in one or two plain sentences. Avoid narrating only the assignment. Explain intent only to the extent
the source supports it; label a design interpretation as an inference.

Weak: "Set `u16BufPtr` to 896."

Better: "Data B belongs to slot 28, so the source descriptor uses sector offset 896. The upload now targets B's slot."

For that example, disclose the teaching scale: 4 units of 4K per slot and 8 sectors per 4K. A ring index describes
where data goes; a processed count describes how much work has been handled. Their values can differ without error.

## Keep the arithmetic available

Put supporting calculations in the step's `deep` layer (folded at 淺/中, open at 深):

```js
// Execute the port before recording the behavior. These names are illustrative;
// use the real source names and a verified statement anchor in the actual generator.
const slot = physicalPage % ringPages;
const index4k = slot * units4kPerPage + offset4k;
const offsetSectors = index4k << sectorTo4kShift;
T.step('source.buffer',
  `Data B uses slot ${slot}; its upload descriptor now addresses that slot.`,
  { short: 'Locate B upload', P: snapshot(),
    simple: 'B gets a place in the staging ring, and the upload is pointed at that place.',
    deep: `slot = ${physicalPage} % ${ringPages} = ${slot}<br>` +
      `4K index = ${slot} × ${units4kPerPage} + ${offset4k} = ${index4k}<br>` +
      `sector offset = ${index4k} × ${2 ** sectorTo4kShift} = ${offsetSectors}` });
```

Anchor the grouped step to the statement implementing or consuming its result. Put only calculations belonging to
that behavior in its `deep`. Use a drill-down when the reader needs several intermediate source highlights. Do not invent `group`,
`children` or other trace fields: they are not part of the current API. Escape any source-derived strings inserted
into HTML; numerical values computed by the port can be formatted directly.

## Make comparisons easy

Put similar fields next to each other with role and unit:

| Field role | Question it answers | Example unit |
|---|---|---|
| Processed count | How much work has this batch handled? | 4K units |
| Source write offset | Where will this payload be stored? | sectors |
| Destination read offset | Where will the consumer retrieve it? | 4K units |

Replace these role labels with real identifiers plus brief explanations on the page. Show only fields necessary for
the current behavior; put scratch arithmetic in `deep`. Keep panel shape and location order consistent so changes
are easy to spot. Use `hw` and `hr` to distinguish the current write and read, including an access that leaves a value
unchanged.

When comparing passes, hold the item and its storage location constant. Teach the shared calculation once. On the
second pass, emphasize the source read that is skipped, the stored data that is reused, and the condition permitting
reuse. Provide a detail link for repeated calculations. Explain intervening work rather than suggesting commands
that happen far apart are adjacent.

## Ask for a prediction that tests understanding

Use a few questions at decisions whose answer follows from the preceding visible state:

- Will this pass read A from the original source again?
- Can the consumer start now, or is a completion condition still missing?
- After this pointer wraps, which existing item must remain available?

Use `ask` on the step that reveals the result. Keep clues visible in the preceding step, and explain the controlling
condition when the answer is revealed. A numerical question is useful when the index or unit distinction is the
lesson; avoid repeating arithmetic quizzes after that distinction has been taught.

## Reader acceptance pass

First read only the `gist` and every `simple` in order (the 淺 setting): it must tell the whole story without a single
identifier, and nothing in it may be contradicted by a deeper layer. Then walk the page from its opening question to
the end at 中 and check whether a reader can explain:

- Where the same item is at each phase, and whether each row describes payload or metadata.
- Why the major branch was taken, what changed, and what the next actor can now do.
- Which condition would change the outcome for one modified input.

Correct confusing steps before adding more panels. Keep the normal route compact, with formulas and line detail
available on demand. Report source/structure checks separately from browser interaction and reader feedback;
passing a checker does not demonstrate that readers learned the behavior.

## Diagrams answer "who and how"; tables answer "which value"

Use the diagram for the questions a newcomer asks first: who are the actors, where does the data live, which way does
each transaction go, and through what (a function call, a plain memory write, MMIO, config access, DMA, an interrupt).
Use tables for the questions a detail reader asks: which exact value changed, which index, which bit. The overview tier
uses only the diagram; a detail page puts the same diagram on top and the tables underneath, both built by one
`snap()` from one state object so they cannot disagree.

On each step light up one or two links at most — the transaction that happens on this line, and its immediate
consequence. If a step needs three or more, it is two steps. Focus the element whose value changes. Put the concrete
value on the link label (`writel(3)`, `SQ[0, 1, 2]`) so the reader does not need the table to follow the story. Keep the
diagram's element positions identical across intro, overview and detail pages; hide what a page does not use with
`show` instead of drawing a new map.

Direction matters more than colour: an arrow starts at the initiator. A DMA read is drawn from the device to RAM even
though the data flows the other way — say the data direction in the step text the first time it appears.

## Draw what the thing IS, not a labelled box

A reader takes in the picture before reading any label. If every element is the same rounded box, the picture says
nothing and the reader has to assemble the model from the words — then the picture has no point. Two rules:

1. **Every box gets a `kind`** that matches what it physically is: software that runs (`code`), a hardware engine
   (`hw`), memory or an address window (`mem`), registers (`regs`), a struct (`struct`), a bus (`bus`), a boundary
   (`group`). Nest them the way the hardware nests: a BAR is a `mem` window on the device holding `regs` tables at
   their offsets; it is not a sibling of the controller. Give `regs`/`struct` boxes `fields` and put values on the
   rows, so "CC.EN became 1" is seen on the CC row, not read from a sentence.
2. **Data structures get their shape** in a `ds` panel instead of a table: a queue is an array or ring with its
   head/tail pointers, a linked list is nodes and arrows starting at the pointer field, a tree is a tree, a memory map
   is address-ordered rows with sizes. Pick by the question the reader has:

| the reader asks | draw |
|---|---|
| who talks to whom, through what | `diagram` with box kinds and transaction links |
| which register / field changed | `regs`/`struct` fields on the diagram |
| where are head and tail, is it full | `array` (or a ring on the diagram) with `ptrs` |
| what points to what, what does this pointer hold | `nodes` (`list` / `tree` / `graph`) via `dsWalk` |
| where does it sit in memory, how far apart | `memory` rows with `at`/`size` and `ptrs` |
| the exact value of everything | `grid` / `kv` tables (folded under the pictures) |

For intrusive structures (Linux `list_head`, `rb_node`, `hlist_node`), never draw node → node: draw the embedded member
and let pointers land on it, and show the container's `memory` layout once so `container_of` is visibly "minus the
offset". A wrong-but-tidy picture teaches the wrong model.

## Writing an intro page

The intro builds the mental model before any code. Its `gist` is the whole system in one sentence. Introduce one element
or one transaction kind per step, on the same map the overview will use, plain-first: the `simple` says what it is for
in general words, the text gives its name — "主機 RAM 裡一個放命令的環（SQ）", "一次寫進裝置暫存器的動作（MMIO 寫）". Say what each element is for and who
writes or reads it, not how it is implemented. A small glossary panel can grow as terms appear.

End with two or three prediction questions that can be answered from the map alone, for example "how does the SSD learn
there is a new command?" or "does the driver read a device register to learn a command completed?". Write each answer
so it names the mechanism and the arrow on the map that shows it. If a reader cannot answer them, fix the intro before
adding detail pages.

## Choosing the tier

Default to the overview tier: it is cheap, verifiable (every step still anchors to a real line) and usually what a
newcomer needs. Make a detail page only for a step the user asks to expand, or when the user's question is about exact
values ("how exactly is X updated"). On the overview, mark every step that would make a good detail page with `drill`
so the user can see what is available and ask for it by name.
