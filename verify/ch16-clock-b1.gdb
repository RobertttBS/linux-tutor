# build: b1
# 開機完成時：CPU 0 用哪個 clocksource / clockevent，換算常數是多少
set print address off
tbreak run_init_process
continue
set $cs = curr_clocksource
printf "ch16 clocksource name=%s rating=%d mult=%u shift=%u max_idle_ns=%llu\n", $cs->name, $cs->rating, $cs->mult, $cs->shift, $cs->max_idle_ns
set $td = (struct tick_device *)((unsigned long)&tick_cpu_device + __per_cpu_offset[0])
set $ce = $td->evtdev
printf "ch16 clockevent name=%s rating=%d mult=%u shift=%u min_delta_ns=%llu max_delta_ns=%llu\n", $ce->name, $ce->rating, $ce->mult, $ce->shift, $ce->min_delta_ns, $ce->max_delta_ns
echo ch16 clockevent event_handler: 
output/a $ce->event_handler
echo \n
echo ch16 clockevent set_next_event: 
output/a $ce->set_next_event
echo \n
set $tk = &timekeeper_data[0].timekeeper
printf "ch16 timekeeper mult=%u shift=%u cycle_interval=%llu xtime_interval=%llu\n", $tk->tkr_mono.mult, $tk->tkr_mono.shift, $tk->cycle_interval, $tk->xtime_interval
printf "ch16 sizeof hrtimer=%lu hrtimer_clock_base=%lu timer_list=%lu timer_base=%lu\n", sizeof(struct hrtimer), sizeof(struct hrtimer_clock_base), sizeof(struct timer_list), sizeof(struct timer_base)
printf "ch16 wheel buckets=%lu timer_bases per cpu=%lu\n", sizeof(((struct timer_base *)0)->vectors) / sizeof(struct hlist_head), sizeof(timer_bases) / sizeof(timer_bases[0])
set $hb = (struct hrtimer_cpu_base *)((unsigned long)&hrtimer_bases + __per_cpu_offset[0])
printf "ch16 hrtimer cpu0 hres_active=%d clock bases=%lu\n", $hb->hres_active, sizeof($hb->clock_base) / sizeof($hb->clock_base[0])
printf "ch16 tmigr hierarchy levels=%u\n", tmigr_hierarchy_levels
