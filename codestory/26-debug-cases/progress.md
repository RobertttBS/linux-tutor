# Ch26 進度

## 完成
- series.json（含 lab，lab 步驟在 shell-b2 映像跑過，答案與輸出一致）、第 1～6 回
- codeviz/26-debug-cases：intro、overview、uaf（detail）
- apps/ch26-{oops,kasan,lockdep,ftrace,bisect,lab}；輸出存在各目錄 output-*.txt
- verify/ch26-{oops,kasan,lockdep,ftrace}-b2（ok）

## 剩下
- 主 agent：README 連結、章節審查、commit

## 未確認
- ftrace 案例裡 kmemleak 掃 4 次沒報出洩漏的原因。查法：對 lab 映像用 kmemleak=scan 多掃幾次，或在 mm/kmemleak.c 的 scan_block 追是誰還指著物件。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
