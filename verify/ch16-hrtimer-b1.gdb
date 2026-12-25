# build: b1
# 開機完成時：tick 本身是哪一支 hrtimer、掛在哪個 clock base；第一次高精度中斷的呼叫鏈
set print address off
tbreak run_init_process
continue
set $ts = (struct tick_sched *)((unsigned long)&tick_cpu_sched + __per_cpu_offset[0])
set $hb = (struct hrtimer_cpu_base *)((unsigned long)&hrtimer_bases + __per_cpu_offset[0])
echo ch16 tick sched_timer function: 
output/a $ts->sched_timer.function
echo \n
printf "ch16 tick timer base index=%u is_hard=%d is_soft=%d\n", $ts->sched_timer.base->index, $ts->sched_timer.is_hard, $ts->sched_timer.is_soft
printf "ch16 tick expires - softexpires = %lld\n", $ts->sched_timer.node.expires - $ts->sched_timer._softexpires
printf "ch16 tick expires %% 4000000 = %lld\n", $ts->sched_timer.node.expires % 4000000
tbreak hrtimer_interrupt
continue
bt 3
printf "ch16 in hrtimer_interrupt, dev=%s\n", dev->name
