#!/bin/sh
# 在 VM 裡，於 ringlog repo 中執行（也就是 git bisect run 呼叫它）。
# 測的是目前 checkout 的版本。結束碼：
#   0    good
#   1    bad
#   125  這個版本測不了（編不起來），請 bisect 換一個
#   255  測試環境本身壞了，中止 bisect
# GUEST=<腳本> 可換成別的測試（預設 guest-test.sh）。
here=$(cd "$(dirname "$0")" && pwd)
lt=$(cd "$here/../.." && pwd)
kb=$HOME/build/b2
guest=${GUEST:-$here/guest-test.sh}
[ -f "$kb/vmlinux" ] && [ -f "$guest" ] || { echo "test.sh: 缺 kernel build 或 guest 腳本"; exit 255; }

w=$(mktemp -d "$HOME/ch26-bisect/test.XXXXXX") || exit 255
trap 'rm -rf "$w"' EXIT
git archive HEAD | tar -x -C "$w" || exit 255		# 只拿 commit 裡的檔案，每次從乾淨的目錄編

if ! make -C "$kb" M="$w" KBUILD_MODPOST_WARN=1 modules >"$w/make.log" 2>&1; then
	grep -m1 'error:' "$w/make.log" | sed 's|.*/test\.[^/]*/||'
	exit 125
fi

MODS="$w/ringlog.ko" TEST="$guest" timeout 120 "$lt/tools/qemu.sh" b2 </dev/null >"$w/boot.log" 2>&1
tr -d '\r' <"$w/boot.log" | grep -E 'ringlog-test|BUG:|WARNING:|Internal error|Kernel panic'
[ -z "$KEEPLOG" ] || cp "$w/boot.log" "$KEEPLOG"

grep -qE 'BUG:|WARNING:|Internal error|Kernel panic' "$w/boot.log" && exit 1	# 核心自己說壞了
grep -q 'ringlog-test: done' "$w/boot.log" || exit 255		# 測試沒跑完，不能下判斷
grep -q 'ringlog-test: PASS' "$w/boot.log"
