# Ch21 eBPF 進度

## 完成
- series.json、回 1–6、lab（series.json 的 `lab`）。
- codeviz/21-ebpf/：intro、overview、verifier（明細）。
- apps/ch21-lab/：`build.sh`（VM 內建置 initramfs 到 /var/tmp/linux-tutor-ch21*.cpio）、`run.sh`。
- verify/ch21-{check,loop,life,jit,maps}-b3：5 項都 ok（需先跑 build.sh）。
- build：code-story 0 fail 0 warn；code-walkthrough 3 頁 ok。截圖：每回桌機、回 6 手機寬。

- 審查意見 P1-1 到 P1-4、P2 已修（新增 linked_mov / linked_and 量測：run.sh linked）。

## 未確認（正文已標）
- 回 1：XDP link 在 loader 結束後的拆除（只讀原始碼）。
- 回 2：`bpf_xdp_adjust_head` 後用舊指標被拒、非 root 路徑、unreachable insn、`len = data_end - data` 寫法。
- 回 4：`infinite loop detected` 訊息、open-coded iterator 實驗。
- 回 5：`BPF_PROBE_MEM` 的 xlated、kallsyms 裡的 `bpf_prog_<tag>_<name>`。
- 回 6：htab `goto again` 重走、刪除後元素被重用的時序。

## 剩餘
- 獨立複審（主 agent 安排）。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
