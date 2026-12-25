# build: b1
# qemu: -drive file=null-co://,format=raw,if=none,id=n0,file.read-zeroes=on -device virtio-blk-device,drive=n0
# 開機時的分割表掃描：第一個進 page cache 的 folio。rootfs 是 tmpfs，不走這條路；區塊裝置的 page cache 走這條。
tbreak filemap_add_folio
continue
set $m = mapping
set $f = folio
printf "ch13 filemap_add_folio: index=%lu nrpages_before=%lu\n", index, $m->nrpages
finish
printf "ch13 S_ISBLK(host)=%d a_ops==def_blk_aops: %d\n", ($m->host->i_mode & 00170000) == 0060000, $m->a_ops == &def_blk_aops
printf "ch13 nrpages=%lu xa_head==folio: %d folio->mapping==mapping: %d\n", $m->nrpages, $m->i_pages.xa_head == (void *)$f, $f->mapping == $m
