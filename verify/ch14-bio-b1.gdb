# build: b1
# qemu: -drive if=none,id=d0,driver=null-co,size=64M,read-zeroes=on -device virtio-blk-device,drive=d0
# 開機時掃分割表的第一個讀取：bio -> blk-mq -> virtio
tbreak blk_mq_submit_bio
continue
set $b = (struct bio *)$x0
set $q = $b->bi_bdev->bd_queue
printf "ch14 bio op=%d sector=%llu size=%u vcnt=%d\n", $b->bi_opf & 0xff, $b->bi_iter.bi_sector, $b->bi_iter.bi_size, $b->bi_vcnt
printf "ch14 queue nr_hw_queues=%u max_sectors=%u max_segments=%u logical_block_size=%u\n", $q->nr_hw_queues, $q->limits.max_sectors, $q->limits.max_segments, $q->limits.logical_block_size
printf "ch14 elevator=%s\n", $q->elevator ? $q->elevator->type->elevator_name : "none"
tbreak virtio_queue_rq
continue
set $hctx = (struct blk_mq_hw_ctx *)$x0
set $rq = ((struct blk_mq_queue_data *)$x1)->rq
# tag 由 sbitmap 的隨機起點決定，每次開機不同，只比有沒有拿到兩種 tag
printf "ch14 virtio_queue_rq hctx=%u driver tag>=0: %d sched tag>=0: %d sector=%llu bytes=%u last=%d\n", $hctx->queue_num, $rq->tag >= 0, $rq->internal_tag >= 0, $rq->__sector, $rq->__data_len, ((struct blk_mq_queue_data *)$x1)->last
python
import gdb
f = gdb.newest_frame(); i = 0
while f and i < 12:
    print("ch14 bt #%d %s" % (i, f.name())); f = f.older(); i += 1
end
