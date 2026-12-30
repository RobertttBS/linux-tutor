# AGENTS.md

## linux-tutor

這個 repo 用 code-story 和 code-walkthrough 兩個 skill，製作 Linux 核心導讀教材。
- 章節內容寫在 `OUTLINE.md`。
- 規則寫在 `SPEC.md`。
- 目前進度與決策寫在 `.ai/RECORD.md`。
- 正在追查的問題寫在 `.ai/DEBUG.md`。

### 每次開始與結束
- 開始工作前：讀 `.ai/RECORD.md` 的 `Current state` 和 `Handoff summary`，再依這次要做的事掛載原始碼：
  - 只改文字、圖、版面、重建網頁：執行 `tools/vm.sh --mount`，不啟動 VM。
  - 要跑實驗、`verify/run.sh`、編 kernel，或寫新的量測數字：執行 `tools/vm.sh`（掛載原始碼並啟動 VM）。
  - 做到一半發現需要 VM：直接執行 `tools/vm.sh`。沒在 VM 跑過的結果不要寫成已驗證。
  - 新實驗先累積（2026-12-25 使用者決定）：記進 `.ai/RECORD.md` 的「待跑實驗」，使用者說「跑實驗」時才開 VM 一次做完。跑之前相關段落標「未驗證」。kernel build 全部保留。
  - VM 已在 2026-12-26 刪除。要用時先跑 `tools/vm-create.sh`，再跑 `tools/build.sh b1`、`b2`、`b3`（實測合計約 67 分鐘）。
- 結束一個回合前：更新 `.ai/RECORD.md` 的 `Current state`、`Open TODOs`、`Handoff summary`，以及這次新增的決策。
- 整個任務完成時（不是每個回合，中斷後還要靠暫存檔接續）清理暫存：
  1. subagent 都結束後才清。值得留的先搬進 repo，例如量測原始輸出放 `verify/`。
  2. 用 `trash` 清空自己的暫存目錄，並確認沒有自己啟動的 headless Chrome 還在跑。
  3. 不是自己建立的只列出來回報，不刪。
- 開 Chrome 一律用 `tools/shot.js`，它會自己關掉 Chrome 並刪設定檔。

### 使用者說「開始學習」「開始上課」或「上第 N 章第 M 回」時
適用於 Claude Code 和 Antigravity，打字或語音都一樣。上課不是開發工作：不用讀，也不用更新 `.ai/RECORD.md`，不用掛載原始碼，也不用開 VM。
1. 先讀 `.claude/skills/tutor-voice/SKILL.md`，照它上課。由你直接和使用者對話，不需要 API key。
2. 使用者沒有指定哪一回時，先執行 `node tutor/claude.js progress`，說出上次進度和它建議的選項，等使用者選。
3. 用 `node tutor/claude.js start <章>-<回>` 開課，只打開它印出的網址（結尾是 `?tutor=claude`）。
4. 不要打開首頁 `http://localhost:4174/`，也不要打開結尾只有 `?tutor` 的網址。那是 API key 版，使用者明確要求時才用。

### 使用者說「開始製作」或「繼續」時
長任務模式：一直做到 `Open TODOs` 清空，中途不停下來等確認（2026-12-25 使用者決定要長任務執行）。
1. 依 `.ai/RECORD.md` 的 `Open TODOs` 順序做。
2. code-story：用 Skill 工具載入 `code-story`，依照 `SPEC.md` §3–§4 和 `OUTLINE.md` 的對應章節執行。
3. 一章還沒有 `series.json` 時：先寫回目表，自己對照 `OUTLINE.md` 檢查，commit，然後直接寫正文。
4. 一次寫一回。每寫完一回：執行 `build.js` 和 `check.js`（都要沒有錯誤）、更新 `.ai/RECORD.md`、本機 `git commit`。
5. 一章的 code-story 完成後：載入 `code-walkthrough`，依 `SPEC.md` §3 做該章的逐步頁面。
6. 一章全部做完時：用沒看過製作過程的 subagent 依 `.claude/skills/chapter-review/SKILL.md` 審查，P1 全部修掉；在 `README.md` 加連結；標記已完成；接下一章。
   - 題庫流程（規則見 `tutor/SPEC.md` §5–§6）：用 `build.js` 重建頁面後執行 `node tutor/inject.js` 和 `node tutor/check.js`，把題目加回去。改了正文而讓 `check.js` 報錯，或改了題庫時，那一回要用 `node tutor/review.js` 重新審題，再執行一次。
7. 某個問題兩種做法都失敗時：記進 `.ai/DEBUG.md`，該處標「未確認」，繼續下一項。
8. 只有以下情況停下來問：要刪除不是自己建立的東西、push 到遠端、或要改 `SPEC.md` §1 的原始碼版本。

### 用 subagent 平行寫章節
- 先做 Ch2 第 1 回，確認產生器和版面正常，它是寫法範本。之後每章派一個獨立的 subagent，同時最多 5 個，不必等某一章整章做完。
- 章節 subagent 用 `general-purpose`，不指定較小的模型。上面第 2–5 步由它做。
- 章節 subagent 只能寫：`codestory/<NN>-*/`、`codeviz/<NN>-*/`、`verify/ch<NN>-*`、`apps/ch<NN>-*`、`kernel/` 和 `builds/` 裡自己新增的 build。它不執行 git，進度記在 `codestory/<NN>-<slug>/progress.md`。
- 只有主 agent 能改 `.ai/`、`OUTLINE.md`、`SPEC.md`、`README.md`、`tools/` 和執行 git。subagent 需要改這些時寫在回報裡。
- 題庫由另外的 subagent 寫，只能寫 `tutor/bank/<章>/`。審題要派沒寫過該章題庫的 subagent，只能寫 `tutor/bank/<章>/` 和 `tutor/reviews/`。`inject.js` 由主 agent 執行。
- kernel build 一次只跑一個，由主 agent 執行。
- 每個 subagent 回來後，主 agent 自己執行 `build.js`、`check.js`、`verify/run.sh`，再派另一個沒寫過該章的 subagent 審查（第 6 步），最後 commit 並更新 `.ai/RECORD.md`。
- 中斷後接續：先讀各章的 `progress.md`，不要重寫已完成的回。

### 要做圖片、動畫、影片或配音時
先看 `.claude/skills/README.md`，依表選 skill，並照它的「注意」欄做。

### 改到讀者看得到的東西時
新增或修改版型、面板或互動之後，先照 `.claude/skills/pm-review/SKILL.md` 把關並修完。


<!-- BEGIN PROJECT CONTINUITY LEDGER -->
## Project Continuity Ledger

Keep the ledger at the selected workspace root, even when source is in a
nested or separate repository. `.ai/RECORD.md` holds durable project state and
concise resolved summaries; `.ai/DEBUG.md` holds active investigation state and
evidence history. Maintain these files without creating other memory files in
the project unless explicitly asked.

### Read order

Before non-trivial work, read `.ai/RECORD.md`. For debugging, read only as far
as needed in this order:

1. `.ai/RECORD.md`: `Current state` and `Handoff summary`.
2. `.ai/DEBUG.md`: `Current snapshot` for the relevant investigation.
3. Its `Corrections and superseded claims`.
4. Only the experiments relevant to the current next test.

Inherited text is context, not fresh proof. Treat unconfirmed, inferred,
provisional, or stale statements as hypotheses until revalidated.

### Debug convergence

- Separate `Reported` wording from what evidence has `Verified`. If they
  differ, update the current snapshot and use the verified problem as the
  acceptance target.
- Cross-check relevant actual-state artifacts against logs and expected
  program behavior. Inspect content, distribution, boundaries, and relationships
  to find the earliest demonstrated inconsistency, including evidence against
  the current hypothesis. Cite source locators and capture/version; distinguish
  inherited conclusions from evidence checked in this investigation.
- Establish capture/version scope and artifact lifetime or reuse where relevant.
  Limit uncertain evidence to supported claims; do not treat an uncertain
  region as proof or as grounds to discard all available state.
- Treat an open question about runtime state as a read to attempt, not a
  terminal label. Before writing "unknown", "not proven", or "correlation
  only", try to answer it from existing artifacts (dump, log, build outputs)
  and record the result, including negative results.
- Missing artifact identity (no ELF/map beside a dump, unlabeled build) is a
  task: compare the artifact with candidate local builds and record the match.
  If no build matches, raw-address reads remain usable; narrow the claims
  instead of skipping the artifact.
- Follow the victim: for a lost, stale, or wrong value, locate the affected
  item (LBA, unit, address, record) in every state store that should hold it
  along its write, staging, persistence, rebuild/load, and lookup path, and
  find the earliest store where it diverges.
- When one instance of a structure is anomalous, census its peers (all banks,
  slots, entries) for size, boundary, and which instances are affected; the
  pattern usually points to the code path.
- Use an available state-query tool for dumps (for firmware DumpMem, the
  `dumpfa-interpreter` skill and its `references/DEBUG_WORKFLOW.md`) instead
  of ad hoc parsing.
- Complete these existing-artifact checks before relying on source audit
  alone, cross-project comparison, new instrumentation, or reruns.
  State what observation is still missing, why it cannot be recovered, and how
  the next test distinguishes explanations. Bound inspection by the failure: a
  peer census of the anomalous structure is expected; blind scans of unrelated
  state are not. Lack of an obvious source bug alone does not justify
  switching projects.
- A known-good version, branch, or configuration of the same project is not
  subject to that ordering: diff it against the failing one alongside the
  artifact checks, list every difference on the failing path, and eliminate
  each one with a stated reason. Test each hypothesis against a passing case
  before reporting it.
- Give important observations stable IDs. Each active hypothesis must state
  which observations it explains, its gaps or required assumptions, a kill
  check, and the cheapest decisive next test.
- Widen before narrowing: list at least six candidates across layers (data
  layout, lifecycle/reset, persistence/flush, concurrency/ordering, build or
  configuration identity, capture artifact), and pattern-hunt the raw artifact
  without a hypothesis (strides, repeated values, fill patterns, boundaries,
  entries that differ from peers). Repeat when all active hypotheses die.
- After that pass, treat three active primary hypotheses as a strong default
  limit. Mark other candidates weakened, rejected, or superseded unless
  complexity justifies keeping more.
- Do not treat different builds, versions, products, datasets, or environments
  as controlled A/B evidence until the single-capture flow and configuration
  or source identity are established.

### Root-cause and fix gates

- Keep root cause `Open` when no model explains all key observations.
- Use `Provisional hypothesis` when one model covers the observations but
  still depends on unobserved runtime assumptions.
- Use `Confirmed` only when the decisive transition was directly observed or
  reproduced and plausible alternatives were killed.
- Call a change a root-cause fix only when it repairs the demonstrated
  violated invariant. Otherwise label it diagnostic instrumentation,
  reproduction aid, defensive mitigation, or speculative candidate.
- Record the violated invariant, restoration mechanism, expected observation
  changes, acceptance test, and validation actually run before promoting a
  fix to verified.

### Ledger ownership and closeout

Update the current snapshot in place; preserve experiments and corrections as
chronological evidence history. Supersede stale claims explicitly. Keep detailed
active reasoning in DEBUG rather than duplicating it in RECORD.

Before handoff, perform a contradiction review: check snapshot currency, clearly
superseded leading claims, root-cause/fix evidence, ledger agreement, and one
prioritized next decisive test. Report new evidence or eliminated hypotheses,
or the precise missing observation blocking progress; ledger or diagram updates
alone do not establish investigation progress. Root cause may remain open.
In the chat reply, lead with the plain-language judgment (what the problem is,
whether it is a product bug, what to do next) and a confidence word. Keep
observation IDs, evidence levels, and kill checks in DEBUG and link to them.
When resolved, retain the trace in DEBUG and put only a concise
root-cause/fix/verification summary in RECORD. If the global instructions
configure central agent memory and the resolution holds a Confirmed conclusion
reusable outside this project, propose one candidate line (what, scope, when
relevant) to the user. Write central memory only after the user approves.
<!-- END PROJECT CONTINUITY LEDGER -->
