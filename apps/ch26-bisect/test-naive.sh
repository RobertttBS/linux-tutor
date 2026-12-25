#!/bin/sh
# 反面教材：把「編不起來」也當成 bad。
"$(dirname "$0")/test.sh"
rc=$?
[ $rc -eq 125 ] && exit 1
exit $rc
