# Ch11 進度

## 完成
- 6 回（ch01–ch06）、series.json（map、整章 lab）、CW 三頁（codeviz/11-page-alloc：intro、overview、buddy 細節頁）。
- lab：apps/ch11-lab（mm11.c、run.sh、slub.sh、debug.sh、hog.c）。verify：ch11-zone-b1、ch11-slub-b1。

## 跑過的量測
- B1：run.sh 全部模式、nopcp=1 的 reserve、slub.sh（有無 slab_debug=FZ）、hog（-m 256M 觸發 OOM）、兩個 GDB verify。
- B2：debug.sh（atomic sleep、fs_reclaim lockdep、KASAN use-after-free）。
- tools/module.sh 不分 build 輸出同一個 mm11.ko：跑 B1 前要用 b1 重編。

## 未確認
- bad page state 未觸發（回 1）。
- highatomic 保留區未觸發、extfrag 次數未量（回 2）。
- reclaim 重試次數未量（回 4）。
- barn 命中率、__slab_free 各分支次數，需要 CONFIG_SLUB_STATS（回 5）。
- mempool 耗盡，需要 CONFIG_FAULT_INJECTION（回 6）。

## 剩下
- 章節審查（chapter-review）、README 連結、commit（主 agent）。
2026-12-25：審查 P1 與 P2 已修。本章完成。
