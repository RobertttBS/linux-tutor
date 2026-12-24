/*
 * 兩個 cgroup：A 放 1 個空轉行程，B 放 3 個，全部綁 CPU 1。
 * 依序量：沒分組、cpu.weight 相同、cgroup_mode 改 smp、B 的權重改 300。
 */
#include "sched-common.h"
#include <sys/mount.h>

int main(void)
{
	const char *name[4] = { "a1", "b1", "b2", "b3" };
	pid_t pid[4];
	char buf[16];
	int i;

	mount("none", "/sys/fs/cgroup", "cgroup2", 0, NULL);
	write_file("/sys/fs/cgroup/cgroup.subtree_control", "+cpu");
	mkdir("/sys/fs/cgroup/a", 0755);
	mkdir("/sys/fs/cgroup/b", 0755);
	pin(0);
	for (i = 0; i < 4; i++)
		pid[i] = hog(name[i], 1, 0);
	printf("group flat\n");
	shares("group flat", pid, name, 4, 5);
	for (i = 0; i < 4; i++) {
		snprintf(buf, sizeof(buf), "%d", pid[i]);
		write_file(i ? "/sys/fs/cgroup/b/cgroup.procs" : "/sys/fs/cgroup/a/cgroup.procs", buf);
	}
	shares("group concur a=100 b=100", pid, name, 4, 5);
	mount("none", "/sys/kernel/debug", "debugfs", 0, NULL);
	system("echo group cgroup_mode: $(cat /sys/kernel/debug/sched/cgroup_mode)");
	write_file("/sys/kernel/debug/sched/cgroup_mode", "smp");
	shares("group smp a=100 b=100", pid, name, 4, 5);
	write_file("/sys/kernel/debug/sched/cgroup_mode", "concur");
	write_file("/sys/fs/cgroup/b/cpu.weight", "300");
	shares("group concur a=100 b=300", pid, name, 4, 5);
	stop_all(pid, 4);
	return 0;
}
