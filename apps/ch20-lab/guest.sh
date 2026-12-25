#!/bin/sh
# guest 裡的 /test：依 /mode 的內容跑一組實驗
case "$(cat /mode)" in
veth) /vethlab ;;
copy) /xsklab copy ;;
zc) /xsklab zc ;;
auto) /xsklab auto ;;
norefill) /xsklab copy norefill ;;
esac
