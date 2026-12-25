# Ch19 TCP/IP 與 socket：進度

## 完成
- 回1 socket 與查找、回2 socket lock、回3 收包、回4 送出、回5 擁塞控制、回6 記憶體壓力。
- codeviz/19-tcp-socket：intro、overview、backlog（細節頁）。
- apps/ch19-lab、verify/ch19-{lookup,lock,rxtx,cc,mem}-b3。

## 實測
- `build.js codestory/19-tcp-socket`：check 6 pages 0 fail 0 warn。
- `build.js codeviz/19-tcp-socket`：ok。
- `verify/run.sh ch19-*`：5 個 ok。
- `apps/ch19-lab/lab.sh`：跑過 3 次。

## 未確認
- BPF 版擁塞控制沒有實際載入（VM 沒有 clang）。查法：回5 第 6 節。
- 子 cgroup 的 socket 記帳沒有實測。查法：回6 第 5 節。
- 小 tcp_mem 時 mem 超過上限，超出部分來自哪條路徑。查法：回6 第 4 節。
- TCPBacklogDrop 沒有重現。

## 剩下
- 由主 agent 派審查。

## 注意
- verify/ch19-*.gdb 依賴 apps/ch19-lab/boot.py（自己開 QEMU），兩者要一起 commit。
2026-12-25：審查 5 個 P1 與 P2 已修。本章完成。
