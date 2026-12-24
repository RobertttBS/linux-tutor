// 綁在 CPU1，以固定的忙碌比例跑 1 秒，再讀自己的 PELT 值。
#define _GNU_SOURCE
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static long long now(void)
{
	struct timespec t;
	clock_gettime(CLOCK_MONOTONIC, &t);
	return t.tv_sec * 1000000000LL + t.tv_nsec;
}

int main(int argc, char **argv)
{
	int pct = argc > 1 ? atoi(argv[1]) : 50;
	long long period = 4000000, start;	/* 4 ms */
	cpu_set_t s;
	char line[256];

	CPU_ZERO(&s);
	CPU_SET(1, &s);
	sched_setaffinity(0, sizeof(s), &s);
	start = now();
	while (now() - start < 1000000000LL) {
		long long t = now();
		while (now() - t < period * pct / 100)
			;
		if (pct < 100) {
			struct timespec d = { 0, period - (now() - t) };
			if (d.tv_nsec > 0)
				nanosleep(&d, NULL);
		}
	}
	FILE *f = fopen("/proc/self/sched", "r");
	printf("duty=%d%%", pct);
	while (f && fgets(line, sizeof(line), f)) {
		long v;
		char k[64];
		if (sscanf(line, "%63s : %ld", k, &v) == 2 &&
		    (!strcmp(k, "se.avg.util_avg") || !strcmp(k, "se.avg.load_avg") ||
		     !strcmp(k, "se.avg.runnable_avg")))
			printf("  %s=%ld", k + 7, v);
	}
	printf("\n");
	return 0;
}
