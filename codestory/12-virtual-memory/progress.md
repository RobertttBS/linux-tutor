# Ch12 進度

## 完成
- 回 1-6（vma、fault-entry、demand、cow、rmap、tlb），build.js 0 fail 0 warn。
- codeviz/12-virtual-memory：intro、overview、cow（detail）。
- lab：apps/ch12-lab/lab.sh（16384 / 32 / 0 次 fault，三種都跑過）。

## 實測
- tools/vm.sh apps/ch12-lab/run.sh（輸出存 output-b1.txt）。
- tools/vm.sh apps/ch12-lab/gdb.sh（輸出存 output-rmap-b1.txt）。
- verify/run.sh ch12-fault-b1、ch12-tlbi-b1。

## 未確認
- 回 3：第一次換出後 SwapCached 204 kB 但 majflt=0 的細節；64kB mTHP。
- 回 4：子行程某一次多複製一份的原因；沿用後遠端 CPU 的 spurious fault。
- 回 5：B2 上回收與大量 exit 併行時 lockdep/KASAN 的結果。
- 回 6：TLBI/DSB 實際執行次數；釋放順序做錯時 KASAN 的反應。

## 剩下
- 無。等獨立審查。
2026-12-25：審查 5 個 P1 與 P2 已修。本章完成。
