# Ch23 進度

- 回 1–6 完成；series.json 含整章 lab。
- codeviz/23-cgroup-namespace：intro、overview、charge（detail）完成。
- lab：apps/ch23-lab（build.sh、run.sh）。
- 量測：verify/ch23-{ns,pidns,user,cg,cpu,mem,high,ovl,seccomp}-b3（build b3）。

## 未確認
- 回 2：MNT_LOCKED 掛載點單獨卸載回 EINVAL；socket fd 傳出後 netns 不拆；cleanup_net 批次處理。
- 回 4：搬 cgroup 後舊頁不重新記帳；rmdir 後 page cache 過繼給父層。
- 回 6：set_active_memcg() 的歸帳差異。
- lab 進階題（high 之上再設 max）。

## 待主 agent
- 審查、commit、README 連結。
