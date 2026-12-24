// 先把 N 個忙迴圈全綁在 CPU0，半秒後放開 affinity，看它們被搬到哪裡。
#define _GNU_SOURCE
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define N 4

static int cpu_of(int pid)
{
	char path[64], buf[512], *p;
	int i, cpu = -1;
	FILE *f;

	snprintf(path, sizeof(path), "/proc/%d/stat", pid);
	f = fopen(path, "r");
	if (!f) return -1;
	if (fgets(buf, sizeof(buf), f)) {
		p = strrchr(buf, ')') + 2;	/* 第 3 欄開始 */
		for (i = 3; i < 39 && p; i++)
			p = strchr(p, ' ') + 1;
		cpu = atoi(p);
	}
	fclose(f);
	return cpu;
}

static void show(const char *when, int *pid)
{
	int i;
	printf("%-22s", when);
	for (i = 0; i < N; i++)
		printf(" task%d:cpu%d", i, cpu_of(pid[i]));
	printf("\n");
}

int main(void)
{
	int pid[N], i, ncpu = sysconf(_SC_NPROCESSORS_ONLN);
	cpu_set_t one, all;

	CPU_ZERO(&one);
	CPU_SET(0, &one);
	CPU_ZERO(&all);
	for (i = 0; i < ncpu; i++)
		CPU_SET(i, &all);
	sched_setaffinity(0, sizeof(one), &one);
	for (i = 0; i < N; i++) {
		pid[i] = fork();
		if (pid[i] == 0)
			for (;;)
				;
	}
	sched_setaffinity(0, sizeof(all), &all);
	usleep(500000);
	show("pinned to cpu0:", pid);
	for (i = 0; i < N; i++)
		sched_setaffinity(pid[i], sizeof(all), &all);
	show("affinity widened:", pid);
	usleep(500000);
	show("500 ms later:", pid);
	for (i = 0; i < N; i++)
		kill(pid[i], SIGKILL);
	return 0;
}
