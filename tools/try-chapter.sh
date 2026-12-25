#!/bin/sh
# 在暫存目錄試建一回，不動到 repo 裡的 HTML 和 series.json。用法：tools/try-chapter.sh codestory/<章>/chNN-*.js <暫存目錄>
# 成功時最後一行是產出的 HTML 路徑，拿去給 tools/shot.js page 截圖。
[ $# -eq 2 ] || { sed -n '2,3p' "$0"; exit 2; }
repo=$(cd "$(dirname "$0")/.." && pwd -P); js=$(basename "$1"); ch=$(basename "$(dirname "$1")"); m=$2/mirror-$ch
mkdir -p "$m/codestory/$ch" || exit 1
for d in tools builds codeviz apps verify; do ln -sfn "$repo/$d" "$m/$d"; done
for d in "$repo"/codestory/*/; do n=$(basename "$d"); [ "$n" = "$ch" ] || ln -sfn "${d%/}" "$m/codestory/$n"; done
cp "$repo/codestory/$ch"/* "$m/codestory/$ch/" || exit 1
node "$m/codestory/$ch/$js" || exit 1
n=${js#ch}; ls "$m/codestory/$ch/${n%%-*}"-*.html
