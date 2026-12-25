#!/bin/sh
# 在 VM 裡執行（先跑過 setup-repo.sh）：看 get_maintainer.pl 怎麼依 Fixes: 加收件人。
# 做一個暫時的「假 kernel tree」：練習 repo 的歷史，加上指到真原始碼的頂層檔案連結。
# 用法：sh apps/ch25-lab/maintainer-demo.sh <patch> [repo，預設 $HOME/ch25-lab]
set -e
K=/Volumes/LinuxSrc/linux
patch=$(readlink -f "$1"); repo=${2:-$HOME/ch25-lab}
tmp=$(mktemp -d "$HOME/ch25-fake.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
git clone -q "$repo" "$tmp/t"
cd "$tmp/t"
for f in COPYING CREDITS Documentation Kbuild MAINTAINERS Makefile README arch drivers fs include init ipc kernel scripts; do
	[ -e "$f" ] || ln -s "$K/$f" "$f"
done
./scripts/get_maintainer.pl --git-since=2000-01-01 "$patch"
