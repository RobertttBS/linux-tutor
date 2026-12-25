#!/bin/sh
# 在 VM 裡執行：建一個小 git repo，裡面有一段歷史，其中一個 commit 弄壞了 ch25_ring_space()。
# 用法：sh apps/ch25-lab/setup-repo.sh [目錄，預設 $HOME/ch25-lab]
# 作者、日期固定，所以每次得到同樣的 commit ID。不寄任何信。
# 做好之後停在 main，目錄裡有：
#   分支 main            3 個 commit，第 2 個弄壞了函式
#   分支 fix-ring-space  main 再加上修正
#   out/0001-*.patch     修正的 patch
#   bad/0001-*.patch     故意寫得很爛的 patch（第 4 回給 checkpatch 看）
#   demo/                故意寫壞的小 module（第 4 回給 W=1 和 sparse 看）
set -e
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$HOME/ch25-lab}
[ -e "$dir" ] && { echo "$dir 已經存在，這次什麼都沒做。確定裡面只有舊的練習 repo，才刪掉它重跑"; exit 1; }
grep -q 'return (tail - head - 1) & (size - 1);' "$here/ch25_ring.c" ||
	{ echo "$here/ch25_ring.c 被改過，先把 - 1 加回去再跑"; exit 1; }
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

# 下面這些不進 git
printf '%s\n' '/*out*/' /bad/ /demo/ '/*.patch' >> .git/info/exclude
stu='Stu Dent <student@example.org>'

git checkout -q -b fix-ring-space
sed -i 's/(tail - head) & (size - 1)/(tail - head - 1) \& (size - 1)/' lib/ch25_ring.c
commit '2026-05-04T10:00:00+0000' "$stu" "lib: ch25_ring: fix off-by-one in ch25_ring_space()" "" \
	"ch25_ring_space() returns 0 for an empty ring and 1 for a full ring," \
	"so a producer stalls on an empty ring and makes a full one look empty." \
	"One slot has to stay unused to tell the two states apart, which is" \
	"what the \"- 1\" removed by the commit below accounted for." "" \
	"Restore it." "" \
	"Found while reading the code. Reproduced with the KUnit suite" \
	"ch25_ring on arm64 QEMU: 3 of 3 cases fail before this change and all" \
	"pass after it." "" \
	"Fixes: fa845bf9e880 (\"lib: ch25_ring: simplify space calculation\")" \
	"Signed-off-by: $stu"
git format-patch -q --base=main -1 -o out

# 爛 patch：只留 patch 檔，不留分支
git checkout -q -b bad-ring main
sed -i 's|^	return (tail - head) & (size - 1);|	/* the minus one is needed because one slot is always kept empty, or else full looks like empty */\
    return (tail - head - 1) \& (size - 1); /* same as the line was before commit fa845bf */|' lib/ch25_ring.c
commit '2026-05-04T10:00:00+0000' "$stu" "Fixed the ring bug." "" \
	"The change made in commit fa845bf was wrong and broke the ring, so this patch puts the minus one back."
git format-patch -q -1 -o bad

git checkout -q main
git branch -q -D bad-ring
cp -r "$here/demo" demo

echo "repo: ${dir}（停在 main）"
git log --oneline main
echo "修正（分支 fix-ring-space）："
git log --oneline main..fix-ring-space
ls -d out/* bad/* demo
