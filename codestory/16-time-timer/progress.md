# Ch16 進度

完成：回 1–6、lab（apps/ch16-lab）、codeviz/16-time-timer（intro、overview、wheel）。

量測：verify/ch16-clock-b1、ch16-hrtimer-b1；apps/ch16-lab/output-*-b1.txt（default、nohz=off、highres=off、trace、observe）。

未確認：
- 回 2：ktime_get_mono_fast_ns 可能倒退的幅度。
- 回 3：實際到期比格的到期點多 0–1 jiffy 的原因。
- 回 4：A 與 B 分開執行那一次沒有 trace，成因是依原始碼推論。
- 回 5：NO_HZ_FULL 未實測（B1 未開）；do_idle 的中斷時窗未實測。

剩餘：審查。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。
