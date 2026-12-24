# Writing a code story

The reader should feel they are **building the thing from zero with the author**, not reading a tour of the source.
Every chapter and every section starts from a goal and a problem; the code comes only when the reader can already
guess what it must do. A reader who opens any section must be able to say in one sentence what it does and why.

`emit()` and `check.js` enforce the mechanical part of these rules (goal, problem, proof, verify, goal titles). The
rest is judgment; the before/after in `references/examples.md` shows it on a real chapter.

## The shape of a chapter (回)

1. **Hero** (automatic) shows the chapter **goal** and **done** from `series.json`:
   - `goal` — 本回總目標, one sentence: 「讓 CPU 能安全地執行第一行 C」.
   - `done` — the state of the world when the chapter is finished: 「PSP 有堆疊、中斷被擋住」.
   - **One chapter, one goal.** If the goal needs 「和」 to join two unrelated things, split it into two chapters.
2. **recall** — 「上回說到」 in 2–4 sentences: the state the last chapter left us in. Do not re-teach.
3. **3–6 sections**, each one step toward the goal, **in the order the problems arise** — not the order of the
   source file. If the file does B before A but A is what the reader needs first, teach A first.
4. **verify** — 驗收: a measurement (GDB registers, a log line, program output) that shows `done` is true. Compare
   it against `done` item by item.
5. **recap** (automatic) lists every section's result — so results must read well on their own.
6. **next** — 「下回預告」: the state we leave things in, and the next goal.

## The four steps of a section (小節)

Every section has four steps, always in this order:

| step | where | what |
|---|---|---|
| **目標** | `section(title, {goal})` | one sentence: what the world looks like after this step |
| **問題** | `section(title, {problem})` | what we have, what is missing, so why this step is needed. Written so the reader can **guess the code before seeing it**. No code yet. |
| **做法** | `p` / `code` / `fig` blocks | now show the code; tie each line back to a part of the problem (「第一行解決『堆疊在哪』」) |
| **結果** | `conclude(html, {proof})` | one sentence + **one measured value** that proves the goal (`p/x $msp → 0x20001058`). If you could not measure it, `proof: '未確認：<how to check>'`. |

**The title is the goal, not the code.** Good: 「讓 CPU 找到第一條指令」「把 MSP 空出來給中斷用」. Bad: 「reset.S 的開頭」
「z_prep_c 做什麼」「MSP 為什麼又設一次？」. `emit()` rejects titles with a function call, an `a_b` identifier, a file
name, `<code>` or a trailing question mark.

```
section  title = goal in plain words           「確保堆疊是我們指定的」
  goal     the world after this step          「不管 CPU 怎麼被啟動，MSP 都指向 z_main_stack 頂端」
  problem  have / missing / so we need …      「向量表設過 MSP 了，但 bootloader 可能直接跳進 z_arm_reset …」
p        one line leading into the code
code     the few real lines that do it, with focus tags
p        each focused line → which part of the problem it solves
fig      the picture of what changed
aside    deep: 進階（可跳過）— everything the main line does not need
conclude the result in one sentence, {proof: measured value}
```

## Main line vs. detail

The main line holds only what the reader **must know to see how this section's goal is reached**. Test: delete the
paragraph — can the reader still follow how the goal is reached? If yes, it is not main line. Move it into
`aside(html, {kind: 'deep'})`, shown as 「進階（可跳過）」 and collapsed by default. Typical candidates:

- `#if` blocks that the current config does not compile (say which config in one clause; details go in the aside)
- symbol aliases (`__start` for `z_arm_reset`)
- how a number is derived (why `0x20`): state the number on the main line, derive it in the aside
- branches taken only in special cases (resume from sleep, chain-loading, another architecture)

A deep aside must not be needed later: never point a later sentence, ref or figure at something only a deep aside
explains. Check the page with `?main` (removes every deep aside): every section must still read complete.

## Explain before use

The first time a syntax, instruction, register, directive, macro or term appears, say what it is in one or two
sentences **before** relying on it. Do not assume low-level syntax is known: assembler directives (`.word`,
`.section`), assembler macros, linker-script syntax, attribute macros, special registers.

Use **what it is / what it is not**: 「`.word` 是組譯器指令，不是 CPU 指令，不會被執行；意思是在這個位置放一個 32 位元的值。」

## Say who uses it, and when

When data or code is used only at a particular time, say **who uses it, when, and whether it is ever used again**:
「向量表前兩格只在復位時被硬體讀一次；之後 MSP 的值由軟體管理，這兩格不再被讀。」

A claim you cannot confirm from source you read (or a measurement you ran) is marked **未確認**, with how to check
it (「未確認：在 GDB 用 `watch` 看這格是否再被讀」).

## Voice

- Spoken and concrete: 「我們來看看它一開頭在做什麼」「很簡單，一個 while 迴圈」「注意那個 xdp_xmit」
  「是不是很形象？」 sparingly. Talk to the reader as 「你」.
- Explain **what the line does to the data**, not what the syntax is: 「把 data 改成新位置」, not 「把 data 指派給 xdp->data」.
- Say why a line exists when the reason is not obvious (「用 RCU 讀，是因為你隨時可能換掉程式，而 poll 迴圈不能停下來等」).
- Name things the first time with the real identifier in `<code>`, then you may use the plain word.
- Bold the one phrase per paragraph that carries the point. Do not bold whole paragraphs.
- Numbers are concrete (「256 位元組」「最多 64 支」) and backed by the code or a `cite`.
- No line numbers in prose — the block header shows them, and `cite` shows them for claims outside blocks.
- Mention what you skip in one clause (「中間那個 bonding 的判斷我們略過」) so the reader does not wonder.

## Analogies

Use one only for an idea that is genuinely abstract (batching, static keys, RCU), at most one or two per chapter, and
always with `limit` — the point where the comparison stops being true. An analogy without its limit teaches a wrong
model the moment the reader leans on it.

## Pictures

Every section gets a picture when data changes shape or place. Pick by the question the picture answers:

| question | figure |
|---|---|
| where in memory is it, what do the pointers point at, what moved? | `memory` (with `states` for before/after) |
| who calls whom, in what order, which path is taken? | `flow` (a fork, an ordering of hooks, a cost comparison) |
| how did we get down here? | `chain` |
| what fields does the structure the code receives have? | `struct` |
| what does each return value / option do? side-by-side comparison? | `table` |
| a batch, a ring, an array of things processed in order? | `queue` |

Rules that keep pictures honest:

- A picture shows **this code's** data, with this code's names, not a generic textbook diagram.
- Widths in a memory strip are illustrative; say so in the caption if sizes differ wildly.
- Link the picture to the text: focus refs on the code lines that create or move each element, `data-ref` spans on
  the words that name them, a `state` on the line that causes the "after".
- Captions say what to notice, in one or two sentences — not a repeat of the title.

## Accuracy

- Only describe behaviour you read in this session. When a claim's line is not shown in a block, `cite` it.
- Prefer an example (driver, board, path) whose code makes the main claim literally true; mention the exceptions in
  a note rather than letting the example contradict the claim.
- If the tree has no `.config`, say in `variant` which options the text assumes; do not invent flag values.
- Comparisons ("XDP treats unknown values as DROP, TC as NEXT") must each point at the code that does it.

## Common mistakes

- A section that only narrates ("then it calls X, then Y") without showing what happens to the data → add the picture.
- A code block of 40 lines with one focus → narrow it with `from`/`to`/`skip`.
- A conclusion that restates the title or says "this section covered…" → write the answer.
- Refs that light something unrelated (a row about a different thing) → only link what is the same object.
- The recall re-explaining last chapter → two to four sentences, then move on.
- A section that starts with code → write the goal and the problem first; the reader should guess the code.
- A section that explains a whole file top to bottom → reorder by the problem each part solves; drop what the goal
  does not need into `deep` asides.
- A main-line paragraph about an `#if` that is off, an alias or a number's derivation → `aside(…, {kind: 'deep'})`.
- `.word`, `ldr r0, =sym`, `KEEP(*(…))` used before it is explained → explain it the first time, what it is / is not.
- A result without a measured value → run it (GDB, log, output) or write `未確認：<how to check>`.
