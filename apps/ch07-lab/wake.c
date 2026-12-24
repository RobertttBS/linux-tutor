// waker 綁 CPU0，sleeper 綁 CPU1。waker 每 5 ms 用 pipe 叫醒 sleeper 一次，共 N 次。
// 印出這段期間 CPU1 收到的兩種 IPI 次數。
#define _GNU_SOURCE
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/wait.h>

static void pin(int cpu)
{
	cpu_set_t s;
	CPU_ZERO(&s);
	CPU_SET(cpu, &s);
	if (sched_setaffinity(0, sizeof(s), &s)) { perror("affinity"); exit(1); }
}

// /proc/interrupts 裡指定名稱那一行的 CPU1 欄
static long ipi_cpu1(const char *name)
{
	char line[256];
	long c0, c1 = -1;
	FILE *f = fopen("/proc/interrupts", "r");
	while (f && fgets(line, sizeof(line), f))
		if (strstr(line, name)) {
			char *p = strchr(line, ':');
			sscanf(p + 1, "%ld %ld", &c0, &c1);
		}
	if (f) fclose(f);
	return c1;
}

int main(void)
{
	int fd[2], n = 200, i;
	char c = 0;
	if (pipe(fd)) return 1;
	if (fork() == 0) {
		close(fd[1]);
		pin(1);
		while (read(fd[0], &c, 1) == 1)
			;
		_exit(0);
	}
	pin(0);
	usleep(100000);
	long r0 = ipi_cpu1("Rescheduling"), f0 = ipi_cpu1("Function call");
	for (i = 0; i < n; i++) {
		usleep(5000);
		if (write(fd[1], &c, 1) != 1) return 1;
	}
	usleep(100000);
	printf("wakeups=%d  CPU1 Rescheduling IPI +%ld  Function call IPI +%ld\n",
	       n, ipi_cpu1("Rescheduling") - r0, ipi_cpu1("Function call") - f0);
	close(fd[1]);
	wait(NULL);
	return 0;
}
