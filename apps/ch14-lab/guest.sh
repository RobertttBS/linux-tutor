#!/bin/sh
# VM 裡（initramfs）執行：由 lab.sh 帶進去當 /test
dmesg -n 1
T=/sys/kernel/tracing
mount -t tracefs none $T
mke2fs /dev/vda >/dev/null 2>&1
mkdir /mnt && mount -t ext4 /dev/vda /mnt || exit 1
mkdir -p /mnt/a/b/c
dd if=/dev/urandom of=/mnt/a/b/c/data bs=4k count=256 2>/dev/null
q=/sys/block/vda/queue
echo "ch14 queue: scheduler=$(cat $q/scheduler) nr_requests=$(cat $q/nr_requests) max_sectors_kb=$(cat $q/max_sectors_kb) read_ahead_kb=$(cat $q/read_ahead_kb)"
for d in /sys/block/vda/mq/*; do echo "ch14 hctx ${d##*/}: cpus=$(cat $d/cpu_list) nr_tags=$(cat $d/nr_tags)"; done

# 只追這個 shell 和它的子行程
echo $$ > $T/set_ftrace_pid
echo 1 > $T/options/function-fork
echo 1 > $T/options/event-fork
echo $$ > $T/set_event_pid

# 一次 open() 走過哪些函式（左邊是函式，<- 右邊是呼叫它的函式）
echo "lookup_fast lookup_slow try_to_unlazy try_to_unlazy_next ext4_lookup" >$T/set_ftrace_filter
echo 0 > $T/tracing_on
echo function > $T/current_tracer
lookup() {
	echo > $T/trace
	/onelookup "$2"
	grep -oE '[a-z0-9_]+(\.[a-z0-9.]+)? <-[a-z0-9_]+' $T/trace | sed "s/^/ch14 $1:   /"
}
sync; echo 3 > /proc/sys/vm/drop_caches
lookup cold /mnt/a/b/c/data
lookup warm /mnt/a/b/c/data
lookup miss1 /mnt/a/b/c/nothing
lookup miss2 /mnt/a/b/c/nothing
echo nop > $T/current_tracer
echo 1 > $T/tracing_on

# 一次 dd 呼叫各函式幾次
FUNCS="filemap_read page_cache_sync_ra ext4_read_folio ext4_readahead submit_bio blk_mq_submit_bio virtio_queue_rq"
echo $FUNCS > $T/set_ftrace_filter
count() {
	echo > $T/trace
	echo function > $T/current_tracer
	dd if=/mnt/a/b/c/data of=/dev/null bs=4k >/dev/null 2>&1
	echo 0 > $T/tracing_on
	line="ch14 $1:"
	for f in $FUNCS; do line="$line $f=$(grep -cE " $f(\.[a-z0-9.]+)? <-" $T/trace)"; done
	echo "$line"
	echo nop > $T/current_tracer
	echo 1 > $T/tracing_on
}
# 第一次冷讀的 block 事件（含檔案系統自己的 metadata）
# kworker 代發的 request 也要看到，所以事件不限 PID
echo > $T/set_event_pid
echo "ch14 == first-cold"
M="block_bio_queue block_bio_backmerge block_rq_issue"
sync; echo 3 > /proc/sys/vm/drop_caches
echo > $T/trace
for e in $M; do echo 1 > $T/events/block/$e/enable; done
dd if=/mnt/a/b/c/data of=/dev/null bs=4k >/dev/null 2>&1
for e in $M; do echo 0 > $T/events/block/$e/enable; done
grep -v '^#' $T/trace | sed 's/^.*\(block_[a-z_]*\):/ch14 \1:/'
sync; echo 3 > /proc/sys/vm/drop_caches
count read-cold
count read-warm

events() {   # $1=標籤 $2...=指令
	tag=$1; shift
	sync; echo 3 > /proc/sys/vm/drop_caches
	ls /mnt/a/b/c >/dev/null
	echo > $T/trace
	for e in $EV; do echo 1 > $T/events/block/$e/enable; done
	"$@" >/dev/null 2>&1
	sleep 1
	for e in $EV; do echo 0 > $T/events/block/$e/enable; done
	echo "ch14 == $tag"
	grep -v '^#' $T/trace | sed 's/^.*\(block_[a-z_]*\):/ch14 \1:/'
}
EV="block_bio_queue block_split block_bio_backmerge block_getrq block_plug block_unplug block_rq_insert block_rq_issue"
# 完成發生在中斷裡
EV="$EV block_rq_complete"
events buffered-1m dd if=/mnt/a/b/c/data of=/dev/null bs=4k
events buffered-64k dd if=/mnt/a/b/c/data of=/dev/null bs=64k count=1
events direct-1m dd if=/mnt/a/b/c/data of=/dev/null bs=1M count=1 iflag=direct
echo none > $q/scheduler
echo "ch14 queue: scheduler=$(cat $q/scheduler)"
events buffered-64k-none dd if=/mnt/a/b/c/data of=/dev/null bs=64k count=1
echo 128 > $q/max_sectors_kb
events direct-1m-max128 dd if=/mnt/a/b/c/data of=/dev/null bs=1M count=1 iflag=direct

# 誰把 hardware queue 排到 kworker 去跑（冷讀一次，依呼叫者分類計數）
echo none > $q/scheduler; echo mq-deadline > $q/scheduler; echo 4096 > $q/max_sectors_kb
echo $$ > $T/set_event_pid
echo blk_mq_delay_run_hw_queue >$T/set_ftrace_filter
echo 0 > $T/tracing_on
echo function > $T/current_tracer
echo 1 > $T/options/func_stack_trace
sync; echo 3 > /proc/sys/vm/drop_caches
echo > $T/trace
echo 1 > $T/tracing_on
dd if=/mnt/a/b/c/data of=/dev/null bs=4k >/dev/null 2>&1
echo 0 > $T/tracing_on
grep '=> ' $T/trace | sed 's/.*=> //' | awk '/blk_mq_run_hw_queue/{getline n; print n}' | sort | uniq -c | sed 's/^ */ch14 async run_hw_queue 的呼叫者: /'
echo 0 > $T/options/func_stack_trace
echo nop > $T/current_tracer
echo 1 > $T/tracing_on
