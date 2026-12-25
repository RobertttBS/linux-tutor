#!/bin/sh
# 重建全部章節並檢查。先 codeviz，再 codestory（連載頁要讀圖解頁的標題）。任何一章失敗就回傳 1。
cd "$(dirname "$0")/.." || exit 1
[ -d /Volumes/LinuxSrc/linux ] || hdiutil attach "$HOME/LinuxStudy/linux-src.sparseimage" >/dev/null || exit 1
log=$(mktemp -d); rc=0; n=0
for tool in code-walkthrough:codeviz code-story:codestory; do
  for d in ${tool#*:}/*/; do
    [ -d "$d" ] || continue
    n=$((n+1)); node "tools/${tool%:*}/scripts/build.js" "$d" >"$log/$n" 2>&1 || { cat "$log/$n"; rc=1; }
  done
done
# 建置會覆寫頁面，所以審過的題庫要重新加回去
node tutor/inject.js >"$log/inject" 2>&1 && tail -1 "$log/inject" || { cat "$log/inject"; rc=1; }
echo "章節資料夾：$n  log: $log  exit: $rc"; exit $rc
