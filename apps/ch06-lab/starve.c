/*
 * 一個 SCHED_FIFO 的空轉行程和一個一般行程搶 CPU 1。
 * 量一般行程拿到多少；再把 CPU 1 的 fair server 關掉量一次。
 */
#include "sched-common.h"
#include <sys/mount.h>

int main(void)
{
	const char *name[2] = { "fifo", "normal" };
	const char *knob = "/sys/kernel/debug/sched/fair_server/cpu1/runtime";
	struct sched_param sp = { .sched_priority = 10 };
	pid_t pid[2];

	mount("none", "/sys/kernel/debug", "debugfs", 0, NULL);
	pin(0);
	pid[1] = hog("normal", 1, 0);
	pid[0] = hog("fifo", 1, 0);
	if (sched_setscheduler(pid[0], SCHED_FIFO, &sp))
		perror("sched_setscheduler");
	system("echo starve fair_server runtime=$(cat /sys/kernel/debug/sched/fair_server/cpu1/runtime) "
	       "period=$(cat /sys/kernel/debug/sched/fair_server/cpu1/period)");
	system("echo starve rt_runtime_us=$(cat /proc/sys/kernel/sched_rt_runtime_us) "
	       "rt_period_us=$(cat /proc/sys/kernel/sched_rt_period_us)");
	shares("starve on ", pid, name, 2, 5);
	write_file(knob, "0");
	shares("starve off", pid, name, 2, 5);
	write_file(knob, "50000000");
	stop_all(pid, 2);
	return 0;
}
