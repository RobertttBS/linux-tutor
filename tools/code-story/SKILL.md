---
name: code-story
description: Explain a code path as a serialized, story-style HTML series where the reader builds the thing from zero — one goal per chapter (回), every section goal → problem → code → measured result, details in collapsible 進階 asides, with memory-layout / flow / struct / table pictures, in the style of 閃客's 《你管这破玩意叫操作系统源码》. Use when the user wants code taught like a series of articles rather than stepped through — "用連載/故事的方式講這段 code", "寫成像閃客那樣的系列", "一回一回講 XDP", "幫我寫 code 導讀文章", "code-story", "把 X 寫成 HTML 教學文章", "續寫下一回" — or to add, insert, regenerate or check a chapter. Works on C firmware and kernel code. Not for step-by-step state viewers (use code-walkthrough), plain chat explanations (use explain), or TraceNotes trees.
---

# Code story

Produce a folder of self-contained HTML pages that teach one code path the way a good serialized tech column does: a
table of contents with a map of the whole path, then chapters (回) that each reach **one goal**. The reader should feel
they are building it from zero with the author, not touring the source. A chapter opens with its goal and the state
when done, and ends with a **measured 驗收** (GDB, log, output). Every section is one step, always **目標 → 問題 →
做法 → 結果**: the goal, the problem (so the reader can guess the code), then **real source** explained line by line
against the problem, **a picture** of what changed, and a one-sentence result with **a measured value**. Section
titles name goals, not code. Detail the goal does not need goes into collapsed 「進階（可跳過）」 asides. A chapter
opens with 「上回說到…」 and ends with 「下回預告」, so the series reads as one story.

The pages are worth trusting because nothing in a code block is typed by hand: every snippet is read from the real file
when the page is generated (through code-walkthrough's `gen-lib.js` source API — anchors, `#if` greying, cite
resolution, git stamp), and `check.js` later reports which snippets or cites have gone stale.

## What is bundled

- `scripts/story-lib.js` — the generator: `project({root, config, flags})` → `chapter({series, n})` with
  `recall / section / p / code / fig / aside / conclude / verify / next / emit`. Validates everything when the page is emitted.
- `scripts/build.js <topicDir> [chNN.js…]` — runs chapter generators, re-runs neighbours whose prev/next links changed,
  writes `index.html` from `series.json`, then runs `check.js`.
- `scripts/check.js <topicDir>` — re-reads the source: shown lines and cites still there? series.json and pages agree?
- `assets/story.template.html` — the fixed reader (chapter and index). Data-driven; a new topic never edits it.
- `references/api.md` — generator API, the seven figure types and their data, series.json format. Read it before
  writing the first generator of a session.
- `references/style.md` — the goal-first rules (chapter goal, the four steps of a section, main line vs. 進階,
  explain before use, who uses it and when), the voice, what each figure type is for, and common mistakes. Read it
  before writing any chapter text.
- `references/examples.md` — a real chapter before and after the rewrite. Read it with style.md.

Requires Node.js and the **code-walkthrough** skill installed next to this one (`../code-walkthrough/scripts/gen-lib.js`,
or set `CODE_WALKTHROUGH_LIB`). No network.

## Ground rules

- **Source stays local.** Pages embed source code. Write them to local disk only; never publish them as an Artifact,
  upload them, or paste them into an external service. Company source is the normal case.
- **Read-only on the source tree.** Generators and pages go in `codestory/<repo>/<topic>/` beside the repository
  (e.g. `Desktop/codestory/linux/xdp-tc/`) or wherever the user says, never inside the repository.
- **Read the code before writing about it.** Every claim about behaviour comes from source you have read in this
  session. If a claim rests on a line that is not in a code block, give it a `cite`.
- **Write in the user's language** (Traditional Chinese for this user unless they ask otherwise). Keep it generic:
  the skill is used on firmware as well as kernel code, so no subsystem-specific rules.

## Workflow

### 1. Outline first (one exchange with the user)

Read enough of the code path to see its shape: entry point, the main stages, where data changes form. Then write
`series.json` (format in `references/api.md`): title, a one-sentence `gist`, a `map` flow figure of the whole path
whose nodes link to chapters, and the chapters — each with a `title`, its one `goal` (本回總目標) and `done` (the state
when finished). Two unrelated goals → two chapters. Show the outline to the user as a short table and ask for changes before writing chapters,
unless they already told you to go ahead. Chapter order follows the data (what happens first comes first); a final
「大完結」 chapter that replays the whole path is usually worth having.

Pick a **concrete example** that makes the story honest. If the obvious example has a quirk that breaks the main
claim (e.g. a software device where data already exists in the later form), choose another one and say why in
`intro`.

### 2. Write one chapter at a time

For chapter N, in `chNN-<slug>.js` beside `series.json`:

1. Read every function you will show, plus the callers and callees you will mention.
2. Plan 3–6 sections in the order the **problems** arise (not the order of the file). For each: a goal title, the
   goal, the problem, and how you will measure the result. Plan the chapter's `verify()` measurement too. Target 15–20 minutes of reading (the build prints an estimate and warns outside 8–25).
3. Write the generator following `references/style.md`. Locate code by **substrings**, never by line numbers in prose;
   keep each code block to the lines that matter (`from`/`to`/`skip`; hard limit 45 shown lines).
4. Connect words, code and pictures: give figure elements ids, point `focus` lines and `<span data-ref>` words at them,
   and use `state` / `data-state` to flip a memory figure between before/after.
5. `node <skill>/scripts/build.js <topicDir> chNN.js` and fix every error (they say exactly what is wrong).
6. Look at the result before reporting it. If Edge/Chrome is available, screenshot sections headlessly with
   `?only=s3` (shows just section 3), e.g.
   `msedge --headless=new --window-size=1300,3000 --screenshot=out.png "file:///…/01-x.html?only=s3"`, and read the PNG.
   Check that labels are not truncated, pointers point where the text says, and nothing overlaps. Open one page with
   `?main`: with every 進階 aside removed, each section must still read complete.

### 3. Later requests

- 「續寫下一回」/「寫第 N 回」 → step 2 for that chapter (its outline entry must exist; add it if the user asks for a new one).
- Insert a chapter → add it to `series.json` with the next free `n` placed where it belongs (renumber only if the user
  wants), then rebuild everything (`build.js <topicDir>` with no file list).
- Source changed → `check.js <topicDir>`; reread what failed, fix the text, rebuild.

## Reporting

Give the user the path to `index.html` and each new chapter, the build line (sections / code / figures / minutes), and
the `check.js` result. Mention anything you simplified or assumed (e.g. no `.config`, so `#if` blocks are not greyed).
