#!/bin/sh
# 在 VM 裡執行：建一個小 git repo，裡面有一段歷史，其中一個 commit 弄壞了 ch25_ring_space()。
# 用法：sh apps/ch25-lab/setup-repo.sh [目錄，預設 $HOME/ch25-lab]
# 作者、日期固定，所以每次得到同樣的 commit ID。不寄任何信。
set -e
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$HOME/ch25-lab}
[ -e "$dir" ] && { echo "$dir 已經存在，先自己刪掉再跑"; exit 1; }
mkdir -p "$dir/lib"
cd "$dir"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q -b main
git config user.name "Stu Dent"
git config user.email "student@example.org"
git config core.abbrev 12

commit() {	# $1 = 日期, $2 = 作者, $3... = 訊息段落
	d=$1; a=$2; shift 2
	msg=""; for p in "$@"; do msg="$msg$p
"; done
	GIT_AUTHOR_DATE=$d GIT_COMMITTER_DATE=$d GIT_AUTHOR_NAME=${a%% <*} \
	GIT_AUTHOR_EMAIL=$(echo "$a" | sed 's/.*<\(.*\)>/\1/') \
		git commit -qa -F - <<MSG
$msg
MSG
}
ada='Ada Author <ada@example.org>'
bob='Bob Refactor <bob@example.org>'

cp "$here/ch25_ring.c" lib/ch25_ring.c
echo 'obj-m := ch25_ring.o' > lib/Makefile
git add lib
commit '2026-01-05T10:00:00+0000' "$ada" "lib: ch25_ring: add ring space helper" "" \
	"Add a helper that returns the number of free slots in a ring." "" \
	"Signed-off-by: $ada"

sed -i 's/(tail - head - 1) & (size - 1)/(tail - head) \& (size - 1)/' lib/ch25_ring.c
commit '2026-03-02T10:00:00+0000' "$bob" "lib: ch25_ring: simplify space calculation" "" \
	"Drop the redundant constant from the expression." "" \
	"Signed-off-by: $bob"

sed -i 's/ \* Teaching example: the helper is not part of the kernel tree./ * Teaching example, not part of the kernel tree./' lib/ch25_ring.c
commit '2026-04-07T10:00:00+0000' "$ada" "lib: ch25_ring: shorten header comment" "" \
	"Signed-off-by: $ada"

echo "repo: $dir"
git log --oneline
