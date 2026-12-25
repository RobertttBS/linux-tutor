# Ch10 進度（2026-12-25）

## 已完成
- code-story：6 回全部寫完（01-publish-subscribe 到 06-percpu）與 index.html，每回約 12–13 分鐘（build 估計）。
- codeviz/10-rcu-percpu：intro、overview、detail（13 步：實跑 10、規格模型 3）。
- apps/ch10-lab：rcu10.ko 各 mode、lab.sh [b1|b2]、pcpu.sh。
- verify/ch10-asm-b1、ch10-tree-b1。

## 量測（實跑）
- lab.sh b1、b2 各 mode；pcpu.sh 抓到一次 PCPU GPR 臨界區中斷。

## 未確認
- 第 1 回 §5：get_cred_rcu 讀到 count 0 的路徑沒有實測（用 kretprobe 計數）。
- 第 3 回 §4：idle CPU 由別人代報 QS 沒有追到事件（rcu:rcu_fqs 的 dti）。
- 第 5 回 §4–6：SRCU 死結、cleanup 防呆、srcu_node 樹升級都沒有實測。
- 第 6 回：PCPU 窗口內真的換 CPU 沒有觀察到；DEBUG_PREEMPT 警告、percpu_counter 誤差沒有實測。
- B1 沒開 CONFIG_SECURITY_YAMA，CW 的 yama 只讀原始碼，串列行為由 port 執行。

## 剩下
- 由沒寫過本章的 agent 審查（chapter-review）。
2026-12-25：審查 P1 與 P2 已修。本章完成。
