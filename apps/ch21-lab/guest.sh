#!/bin/sh
# initramfs 裡的 /test。要跑哪些項目：先看 /mode（GDB 量測用的映像），
# 沒有的話看 kernel 命令列的 ch21=。
cd /
mount -t bpf none /sys/fs/bpf
mount -t debugfs none /sys/kernel/debug 2>/dev/null
sel=$(cat /mode 2>/dev/null || sed 's/.*ch21=\([^ ]*\).*/\1/' /proc/cmdline)
want() { case ",$sel," in *,all,*|*,$1,*) echo "=== $1"; true;; *) false;; esac; }

if want verify; then
	for p in ok_check no_check off_by_one no_null no_null_var count; do
		./lab load verif.bpf.o $p 1
	done
fi
if want loop; then
	./lab load loop.bpf.o bounded 0
	./lab load loopbig.bpf.o bounded 0
	./lab load loop.bpf.o linear 0
	./lab load loopbig.bpf.o linear 0
	./lab load loop.bpf.o unbounded 1 | tail -12
	./lab load loop.bpf.o branches 0
	./lab load loop.bpf.o branches_precise 0
	./lab load loop.bpf.o branches_free 0
fi
if want loopv; then
	./lab load loop.bpf.o bounded 2 | grep -E 'loop header|processed'
	./lab load loopbig.bpf.o linear 2 | grep -vE '^(;|$)' | head -60
fi
if want okv; then
	./lab load verif.bpf.o ok_check 2 | grep -E '^([0-9]+:|from|processed|==>)'
fi
if want tnum; then
	./lab load verif.bpf.o tnum8 2 | grep -E '^([0-9]+:|from|processed|==>)'
fi
if want brv; then
	./lab load loop.bpf.o branches 2 | sed -n '/^0: R1=ctx/,$p' | grep -E '^([0-9]+:|from|processed|==>|mark_precise)' | head -90
	echo "--- precise"
	./lab load loop.bpf.o branches_precise 2 | sed -n '/^0: R1=ctx/,$p' | grep -E '^([0-9]+:|from|processed|==>|mark_precise)' | head -120
fi
if want linked; then
	for p in linked_mov linked_and; do
		echo "--- $p"; ./lab load loop.bpf.o $p 2 | grep -E '^([0-9]+:|from|processed|==>)'
	done
fi
if want safe; then
	for p in branches branches_precise; do
		echo "--- $p"; ./lab load loop.bpf.o $p 2 | grep -E 'safe$|^from .*safe|processed' 
	done
fi
if want linear; then
	./lab load loopbig.bpf.o linear 0 | tail -2
fi
if want stack; then
	./lab load stack.bpf.o stack768 0
	echo 0 > /proc/sys/net/core/bpf_jit_enable
	echo "--- bpf_jit_enable=0"
	./lab load stack.bpf.o stack768 1 | grep -E 'invalid|stack|==>'
	echo 1 > /proc/sys/net/core/bpf_jit_enable
fi
if want ref; then
	./lab load ref.bpf.o paired 1
	./lab load ref.bpf.o leak 1
fi
if want jit; then
	sysctl -w net.core.bpf_jit_enable=1 >/dev/null
	./lab run verif.bpf.o count 1 keep &
	sleep 2
	echo "--- xlated"; bpftool prog dump xlated name count
	echo "--- jited"; bpftool prog dump jited name count opcodes 2>&1 | head -60
	bpftool prog show name count
	cp /sys/kernel/debug/kprobes/list /dev/null 2>/dev/null
	kill %1
fi
if want maps; then
	./lab rb rb.bpf.o
fi
if want core; then
	LIBBPF_DEBUG=1 ./lab load core.bpf.o read_pid 1 2>&1 | grep -E 'CO-RE|relo|==>|current_task|\(61\)|\(63\)'
fi
if want life; then
	echo "--- before"; bpftool prog show | grep -c xdp
	./lab hold verif.bpf.o count /sys/fs/bpf/count
	echo "--- loader 已結束，pin 還在"; bpftool prog show name count
	rm /sys/fs/bpf/count
	sleep 1
	echo "--- 刪掉 pin 之後"; bpftool prog show name count; echo "(空白代表已釋放)"
fi
