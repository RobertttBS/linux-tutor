# RECORD.md

## Current state

Status: 佈置完成，尚未寫任何一回正文。
Last meaningful update: 2026-12-25（初始化）
Current milestone: Ch2（kernel 的資料結構），試做章
Current blocking issue: 無

## Active goals

1. Goal: `OUTLINE.md` 的 17 章全部做成 code-story 系列和 code-walkthrough 頁面。
   Acceptance condition: 每章符合 `SPEC.md` §5。
   Evidence status: Reported

## Durable project facts

- Fact: source root `/Volumes/LinuxSrc/linux` 是 `v7.4`（`87b69755cfd3`），clone 後 `git status` 沒有任何變更。
  Scope: 所有章節
  Evidence: 2026-12-25 `git rev-parse`、`git status --porcelain`。
- Fact: `OUTLINE.md` 的 196 個路徑都存在。⚠ 項目由兩個 subagent 讀原始碼查證；「內容」和「課本差異」只做部分抽查，寫每一回時要重讀原始碼。
  Scope: OUTLINE
  Evidence: `tutor-init/scripts/check.py` 印出 OK；subagent 回報。
- Fact: 7.4 跟常見知識差異大：SLUB 用 sheaves、fair class 只有一棵 rbtree、arm64 preemption 只剩 full/lazy、kernel 通常跑在 EL2。
  Scope: Ch1、Ch6、Ch11
  Evidence: `OUTLINE.md` 各章 ⚠ 的行號。

## Architecture and decisions

### 2026-12-25: 範圍、架構、版本

Status: Accepted（使用者決定）
Context: 仿照 zephyr_tutor 做 Linux 版。
Decision: 核心機制（不含網路路徑）、arm64、固定 v7.4、只留本機、讀者是學過 OS 的大學生與碩士生、家教原型不搬、Zephyr 對照不是主軸。
Reason: 使用者在對話中確認。
Impact: `SPEC.md`、`OUTLINE.md`。
Verification: 不適用。

### 2026-12-25: 長任務不停下來確認回目表

Status: Accepted
Context: 使用者要佈置好後直接長任務執行。
Decision: 回目表寫完自行檢查後直接寫正文。
Reason: 原本的停止點會中斷長任務。
Impact: `AGENTS.md`。要恢復確認，改「使用者說開始製作」第 3 步。
Verification: 不適用。

### 2026-12-25: 試做章是 Ch2

Status: Accepted
Context: 使用者舉的例子就是 linked list 和 rbtree。
Decision: 順序 Ch2 → Ch1 → Ch3 → … → Ch17。
Reason: Ch2 最能定調「課本對照工程」的寫法。
Impact: Open TODOs。
Verification: 不適用。

## Recent completed work

- Date: 2026-12-25
  Outcome: 建立 repo、VM、建置與量測腳本、產生器副本、審查 skill、大綱。
  Verification: 見上方 facts 和 `SPEC.md` §2 的 build 狀態。

## Constraints and conventions

- Constraint: 原始碼樹只讀；push 或公開前先問使用者。
  Reason: `SPEC.md` §1、§7。

## Known risks

- Risk: 重開機後原始碼磁碟和 VM 沒有掛載。
  Trigger: 找不到 `/Volumes/LinuxSrc/linux`。
  Mitigation: 執行 `tools/vm.sh`。
- Risk: 產生器從 zephyr_tutor 複製，只改了原始碼連結；還沒有用 Linux 的頁面跑過。
  Trigger: 第一次 `build.js`。
  Mitigation: Ch2 第 1 回做完就截圖檢查。
- Risk: `B1` 沒開 KASAN、lockdep、MGLRU。
  Trigger: Ch9、Ch13、Ch17 的實測。
  Mitigation: 依 `SPEC.md` §2 另開 build。

## Open TODOs

- TODO: Ch2 回目表與正文、CW 頁面。
  Priority: 1
  Next action: `tools/vm.sh`，讀 `OUTLINE.md` Ch2，寫 `codestory/02-<slug>/series.json`。
- TODO: Ch1，接著 Ch3–Ch17。
  Priority: 2
  Next action: 依序。

## Resolved debug summaries

無。

## Handoff summary

Read first: `SPEC.md` §3–§5、`OUTLINE.md` Ch2。
Current priority: Ch2。
Do not repeat: 不要用 `~/Desktop/linux` 當原始碼。
Next action: 寫 Ch2 回目表。
