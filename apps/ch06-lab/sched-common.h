/* ch06 實驗共用：把行程綁到指定 CPU、讀它實際用掉的 CPU 時間 */
#define _GNU_SOURCE
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static void pin(int cpu)
{
	cpu_set_t set;

	CPU_ZERO(&set);
	CPU_SET(cpu, &set);
	if (sched_setaffinity(0, sizeof(set), &set))
		perror("sched_setaffinity");
}

/* /proc/<pid>/schedstat 的第一欄：累計在 CPU 上的奈秒 */
static unsigned long long runtime_ns(pid_t pid)
{
	unsigned long long v = 0;
	char path[64];
	FILE *f;

	snprintf(path, sizeof(path), "/proc/%d/schedstat", pid);
	f = fopen(path, "r");
	if (!f || fscanf(f, "%llu", &v) != 1)
		perror(path);
	if (f)
		fclose(f);
	return v;
}

static __attribute__((unused)) void write_file(const char *path, const char *val)
{
	FILE *f = fopen(path, "w");

	if (!f || fputs(val, f) < 0)
		perror(path);
	if (f && fclose(f))
		perror(path);
}

/* 建一個只會空轉的子行程，綁在 cpu 上 */
static pid_t hog(const char *name, int cpu, int nice_val)
{
	pid_t pid = fork();

	if (pid)
		return pid;
	prctl(PR_SET_NAME, name);
	pin(cpu);
	if (setpriority(PRIO_PROCESS, 0, nice_val))
		perror("setpriority");
	for (;;)
		__asm__ volatile("" ::: "memory");
}

/* 讓 n 個行程跑 secs 秒，印出每個拿到的比例 */
static void shares(const char *tag, pid_t *pid, const char **name, int n, int secs)
{
	unsigned long long a[8], d[8], total = 0;
	int i;

	sleep(1);
	for (i = 0; i < n; i++)
		a[i] = runtime_ns(pid[i]);
	sleep(secs);
	for (i = 0; i < n; i++) {
		d[i] = runtime_ns(pid[i]) - a[i];
		total += d[i];
	}
	for (i = 0; i < n; i++)
		printf("%s %-6s %5.1f%%\n", tag, name[i], total ? 100.0 * d[i] / total : 0.0);
}

static void stop_all(pid_t *pid, int n)
{
	int i;

	for (i = 0; i < n; i++)
		kill(pid[i], SIGKILL);
	while (wait(NULL) > 0)
		;
}
