#!/bin/sh
# 在 VM 裡於 make-repo.sh 建好 repo 之後跑：比較三個候選修法、產生 fix.patch、示範 skip 與 replay。
LT=$(cd "$(dirname "$0")/../.." && pwd)
B=$LT/apps/ch26-bisect; cd $HOME/ch26-bisect/ringlog && git checkout -q main && git reset -q --hard 0330fec
echo "== 修之前"; GUEST=$B/regress.sh $B/test.sh; echo "exit=$?"
for c in B C; do
  git reset -q --hard 0330fec
  [ $c = B ] && { echo "== 候選 B：容量改回 8"; sed -i "s/#define RING_SIZE 6/#define RING_SIZE 8/" ringlog.c; }
  [ $c = C ] && { echo "== 候選 C：容量改成 4"; sed -i "s/#define RING_SIZE 6/#define RING_SIZE 4/" ringlog.c; }
  git commit -q -am tmp; GUEST=$B/regress.sh $B/test.sh; echo "exit=$?"
done
git reset -q --hard 0330fec
echo "== 候選 A：改回取餘數"
sed -i "s/return &ring\[seq & (RING_SIZE - 1)\];/return \&ring[seq % RING_SIZE];/" ringlog.c
mkdir -p tests; cp $B/regress.sh tests/; git add -A
GIT_AUTHOR_DATE=2026-01-20T10:00:00+0000 GIT_COMMITTER_DATE=2026-01-20T10:00:00+0000 git commit -q -F $B/fix-message.txt
GUEST=$PWD/tests/regress.sh $B/test.sh; echo "exit=$?"
git format-patch -q -1 --no-signature --stdout > $B/fix.patch
echo "== checkpatch"; perl /Volumes/LinuxSrc/linux/scripts/checkpatch.pl --no-tree $B/fix.patch | head -6
echo "== Fixes 行"; git -c core.abbrev=12 log -1 --pretty="Fixes: %h (\"%s\")" 7f3303c
echo "== 只剩 skip 時"; git bisect start 7f3303c 1bdc6d4 >/dev/null 2>&1; git bisect skip; git bisect reset >/dev/null 2>&1
git reset -q --hard 0330fec
echo "== log 與 replay"; git bisect start main v1.0 >/dev/null; git bisect run $B/test.sh >/dev/null 2>&1; git bisect log | grep -v "^#" > /tmp/ch26.log; git bisect reset >/dev/null 2>&1
cat /tmp/ch26.log; echo "-- 刪掉最後兩行再 replay"; head -n -2 /tmp/ch26.log > /tmp/ch26b.log; git bisect replay /tmp/ch26b.log 2>&1; git bisect reset >/dev/null 2>&1; rm /tmp/ch26.log /tmp/ch26b.log
