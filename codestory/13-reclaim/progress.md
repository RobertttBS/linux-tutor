# Ch13 進度

完成：
- 第 1–6 回（build.js / check.js 0 fail 0 warn，每回 12–15 分鐘）
- codeviz/13-reclaim：intro、overview、folio（detail）
- apps/ch13-lab：b1 全部 mode、b3 journey/lru/refault 跑過；fault 另加「msync 後再寫」並重跑 b1
- verify/ch13-pagecache-b1、ch13-reclaim-b1：ok

未確認（頁面上已標）：
- fraction 的執行期值；inactive_is_low 判斷當下讀到的統計值
- fork 共用 swap 槽的次數變化；reclaim_retry 逐輪記錄
- oom_reaper 實際收記憶體的路徑；overcommit 三種模式的行為

剩下：另派 subagent 審查（主 agent）。

審查修正（已改、建置通過）：2.1 改貼 mark_buffer_dirty 並加三條路的表（lab mode wpath）；oom_score 與 cgroup 分母（mode oomadj100）；MADV_RANDOM 熱快取一列；其餘 P2。
oom 測試有時連殺兩個，成因未確認。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。
