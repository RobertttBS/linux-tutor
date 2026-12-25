#!/bin/sh
# 在 VM 裡執行：建一個小的 git repo（ringlog module，16 個 commit，v1.0 是第一個）。
# 用法：sh apps/ch26-bisect/make-repo.sh [目錄，預設 ~/ch26-bisect/ringlog]
# 作者、日期固定，所以每次建出來的 commit hash 都一樣。
set -e
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$HOME/ch26-bisect/ringlog}
[ ! -e "$dir" ] || { echo "$dir 已存在，先刪掉或換一個目錄"; exit 1; }
git init -q -b main "$dir"
cd "$dir"
git config user.name "Ring Dev"; git config user.email dev@example.com
git am -q --committer-date-is-author-date "$here"/patches/*.patch
git tag v1.0 "$(git rev-list --max-parents=0 HEAD)"
git log --reverse --format='%h %s'
