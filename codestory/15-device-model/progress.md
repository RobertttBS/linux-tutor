# Ch15 進度

## 完成
- code-story 6 回（kobject、dt-to-device、match-bind、probe、deferred、resources），build 與 check 通過。
- codeviz/15-device-model：intro、overview（CW 候選不是詳細級，不做 detail 頁）。
- lab：apps/ch15-lab；verify：ch15-probe-b1、ch15-devres-b1。

## 量測
- `tools/module.sh apps/ch15-lab b1|b2`（換 build 要重編，跑完刪 .ko）。
- `tools/vm.sh apps/ch15-lab/lab.sh <tree|match|order|fail|off|timeout|sysfs|life|proxy|uaf|uaf-fixed> [b1|b2]`。
- 輸出存在 apps/ch15-lab/output-*.txt。uaf 與 uaf-fixed 用 b2。

## 未確認
- remove sysfs 屬性時持鎖造成的死結，沒有在 B2 重現（第 1 回）。
- 兩個 driver 配同一裝置且第一個 probe 失敗，沒有實測（第 3 回）。
- devm_add_action_or_reset 的失敗路徑沒有做 fault injection（第 6 回）。
- mtd 對 of_platform_populate 傳 NULL 是否刻意（第 2 回）。

## 剩下
- 審查意見（P1 四項、P2、device link 對照表）已修，待複審。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
