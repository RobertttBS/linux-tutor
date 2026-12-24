# Ch1 進度

## 已完成
- series.json（回目表、predict、lab、map）。
- 第 1–5 回：ch01–ch05。build.js：5 頁，0 fail，0 warn，每回估 ~12 分鐘。

## 跑過的實測（2026-12-25，build B1）
- verify/ch01-{el,el-virt,el-vhe,read,initcall,syscall,ftrace,jumptable}-b1
- apps/ch01-lab/lab.sh（unlikely 與 likely 兩版）、kbuild.sh、graph.sh
- Kconfig FS_DAX 實驗（暫存 O= 目錄）、gen_compile_commands.py、gdb info line、get_maintainer.pl --no-git

## 未確認
- 回1：CPU 進入層不一致的情況，QEMU 未重現。
- 回4：ext4 掛載後實際用哪一張 address_space_operations（沒有 ext4 磁碟）。
- 回5：CFI build 上 static_call 的指令（沒有 CFI build）。

- codeviz/01-overview：intro.html、overview.html（build ok）。截圖已看。

- 審查修正完成：PAN、text 唯讀時機、def_chr_fops、module 門檻限 B1、jump_label 空函式、VHE 預設條件、回 1 時間軸、四張 flow 圖改 table/chain。build/check/verify 通過。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。
