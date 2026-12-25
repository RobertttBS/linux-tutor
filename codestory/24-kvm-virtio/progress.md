# Ch24 進度

## 已完成
- 可行性：QEMU TCG `-M virt,virtualization=on,gic-version=3` 有 /dev/kvm。cortex-a57 走 nVHE，-cpu max 走 VHE。兩者都能跑 guest。
- series.json（6 回）、ch01–ch06 正文。
- codeviz/24-kvm-virtio：intro、overview、vq（detail）。anchor 已逐步核對。
- lab：apps/ch24-lab/（build.sh、run.sh、kvmlab.c、vblk.c、guest.sh）。
- 量測：verify/ch24-{exit,world,nvhe,s2,huge,irq,vq}-b3（先跑 apps/ch24-lab/build.sh）。
- 截圖檢查與 shot.js audit。

## 未確認
- mmu notifier 競態、dirty logging、slot 外指令抓取的注入、kick 時序、vhost 路徑：只讀原始碼。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。
