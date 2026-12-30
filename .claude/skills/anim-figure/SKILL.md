---
name: anim-figure
description: Make a teaching figure that moves — a small inline SVG animation the reader can play, pause and step back through, synced with real code lines, and exportable to GIF, MP4 or a PNG contact sheet. Use when a tutorial, code-story chapter, README or slide needs a picture of something changing over time (pointer rewiring, tree rotation, copy-on-write, page states, locks and grace periods on a timeline) — "做一個動畫", "做一張 GIF", "這裡用圖比較好懂", "把這個過程畫成動圖", "教材圖片", "anim-figure", "make an animated diagram". Also use to decide whether a passage deserves an animation, a static picture or a table. Not for full step-through pages of a function (use code-walkthrough), data charts (use dataviz), or Excalidraw call graphs (use c-callgraph).
---

# Animated teaching figure

One figure answers one question the text cannot answer well. The output is an HTML figure driven by a plain-data
spec; GIF and MP4 are exports of the same spec, for places that cannot run HTML.

## 1. Decide whether to animate

Finish this sentence first: 「看完這張圖，讀者會懂 ＿＿＿」. If you cannot, there is no figure to make.

| the hard part for the reader | make |
|---|---|
| the **order** of changes, or **where something moves** | animation (this skill) |
| shape: a tree, an address space, who points to whom | static picture |
| when things overlap in time, and the order is obvious at a glance | static timeline |
| comparing attributes, looking up a value | table |
| stepping through a whole function with its variables | code-walkthrough page |

At most one animation per chapter or article section group. Two in a row compete with each other and with the text.
Prefer HTML. Export a GIF only for a README, slide or chat: readers cannot pause it, and it has one fixed theme.
Do not use AI image generation for technical figures: labels and arrows come out wrong and cannot be checked.

## 2. Get the facts

Read the source for every step before drawing it. Each step is a claim about behaviour. Copy code lines from the
real file (shorten only by dropping wrappers, and say so in `legend`), and put the path in `code.cite`. State in
`legend` what is left out or not to scale.

## 3. Write the spec

Read `references/spec.md`, then start from the closest example:

| example | pattern |
|---|---|
| `examples/rbtree-rotate.js` | pointers change one at a time, then nodes move together |
| `examples/fork-cow.js` | objects appear, arrows are redirected, permissions change |
| `examples/rcu-grace-period.js` | timeline with growing bars and a moving "now" line |

- One change per step. If `say` needs 「然後」 twice, split the step.
- Keep positions fixed while pointers change. Move things only in a step whose point is the movement.
- First step: the situation and its problem. Last step: the result, and what stayed the same.
- `say` explains why or what follows; the picture already shows what changed.
- Everyday words in labels, real names in code lines. Same name for the same thing in figure and text.
- Keep `width` at 390 or less if you can. Wider figures scroll sideways on a phone, and readers miss what is off screen.

## 4. Build and look

```bash
S=.claude/skills/anim-figure/scripts                  # from the repo root
node $S/build.js fig.js fig.html                     # validates; fix every line it prints
node $S/export.js fig.html --sheet fig.png           # every step in one image
node $S/export.js fig.html --gif fig.gif --mp4 fig.mp4   # only if needed
```

Read the sheet PNG before reporting. For each step check: the arrow points where `say` claims, nothing overlaps,
labels are complete, and the highlighted code line matches the change. Check `--theme dark` once as well.
Then have the text around the figure say what to look for before it, and the conclusion after it.

Needs Node 22+, Chrome and ffmpeg (ffmpeg only for GIF, MP4 and sheets). No network, no npm packages.
Figures may quote private source: keep them local unless the user asks to publish.

## Embedding

Specs are plain data, so another generator can carry them in its page data. See "Using it" in `references/spec.md`.
If the project has its own copy of a generator, follow that project's rules before changing it.
