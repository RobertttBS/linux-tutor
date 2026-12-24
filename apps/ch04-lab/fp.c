/*
 * 用 function tracer 數：context switch 幾次，user 的 FP/SIMD 暫存器又被載回幾次。
 */
#define _GNU_SOURCE
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

#define T "/sys/kernel/tracing/"

static void put(const char *file, const char *val)
{
	FILE *f = fopen(file, "w");

	if (!f || fputs(val, f) < 0 || fclose(f)) { perror(file); exit(1); }
}

static void count(const char *what)
{
	char line[512];
	long load = 0, sw = 0;
	FILE *f = fopen(T "trace", "r");

	while (f && fgets(line, sizeof(line), f)) {
		load += strstr(line, "fpsimd_restore_current_state <-") != NULL;
		sw += strstr(line, "sched_switch:") != NULL;
	}
	fclose(f);
	printf("ch04 %-28s context switches=%-4ld fp restores=%ld\n", what, sw, load);
}

int main(void)
{
	int a[2], b[2], i;
	volatile double d = 1.0;
	char c = 'x';
	cpu_set_t one;

	setvbuf(stdout, NULL, _IONBF, 0);
	CPU_ZERO(&one);
	CPU_SET(0, &one);
	sched_setaffinity(0, sizeof(one), &one);	/* 兩個行程擠同一顆 CPU */
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	put(T "set_ftrace_filter", "fpsimd_restore_current_state");
	put(T "current_tracer", "function");
	put(T "buffer_size_kb", "4096");
	put(T "events/sched/sched_switch/enable", "1");

	put(T "trace", "0");
	put(T "tracing_on", "1");
	for (i = 0; i < 1000; i++)
		syscall(SYS_getppid);
	put(T "tracing_on", "0");
	count("1000 getppid");

	put(T "trace", "0");
	put(T "tracing_on", "1");
	for (i = 0; i < 100; i++)
		usleep(2000);		/* 睡著：換到 idle (kernel thread) 再換回來 */
	put(T "tracing_on", "0");
	count("100 usleep");

	if (pipe(a) || pipe(b))
		return 1;
	if (!fork()) {
		for (i = 0; i < 1000; i++) {
			if (read(a[0], &c, 1) != 1) _exit(1);
			d = d * 1.5;
			if (write(b[1], &c, 1) != 1) _exit(1);
		}
		_exit(0);
	}
	put(T "trace", "0");
	put(T "tracing_on", "1");
	for (i = 0; i < 1000; i++) {
		if (write(a[1], &c, 1) != 1 || read(b[0], &c, 1) != 1)
			return 1;
		d = d * 1.5;
	}
	put(T "tracing_on", "0");
	count("1000 pipe round trips");
	wait(NULL);
	return 0;
}
