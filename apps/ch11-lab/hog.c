// 開機後的 /test：吃匿名記憶體直到 OOM killer 出手，前後比較 /proc/vmstat。
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/klog.h>
#include <sys/wait.h>

static const char *keys[] = { "pgalloc_dma", "allocstall_dma", "allocstall_normal", "allocstall_movable",
	"pageoutrun", "pgscan_kswapd", "pgscan_direct", "compact_stall", "oom_kill" };
#define NK (int)(sizeof(keys) / sizeof(keys[0]))

static void vmstat(long long *v)
{
	char k[64];
	long long x;
	FILE *f = fopen("/proc/vmstat", "r");

	while (f && fscanf(f, "%63s %lld", k, &x) == 2)
		for (int i = 0; i < NK; i++)
			if (!strcmp(k, keys[i]))
				v[i] = x;
	if (f)
		fclose(f);
}

int main(void)
{
	long long a[NK] = {0}, b[NK] = {0};
	static char log[1 << 16];
	int st, n;

	klogctl(8, NULL, 1);	/* console 只印最緊急的訊息 */
	klogctl(5, NULL, 0);	/* 清 dmesg */
	vmstat(a);
	if (fork() == 0) {
		for (long mib = 0; ; mib++) {
			char *p = malloc(1 << 20);
			if (!p)
				_exit(2);
			memset(p, 1, 1 << 20);
			if (mib % 32 == 0) {
				printf("hog: touched %ld MiB\n", mib);
				fflush(stdout);
			}
		}
	}
	wait(&st);
	vmstat(b);
	printf("hog: child killed by signal %d\n", WIFSIGNALED(st) ? WTERMSIG(st) : 0);
	for (int i = 0; i < NK; i++)
		printf("vmstat %-18s +%lld\n", keys[i], b[i] - a[i]);
	n = klogctl(3, log, sizeof(log) - 1);
	log[n > 0 ? n : 0] = 0;
	for (char *l = strtok(log, "\n"); l; l = strtok(NULL, "\n"))
		if (strstr(l, "invoked oom-killer") || strstr(l, "Out of memory") || strstr(l, "gfp_mask"))
			printf("%s\n", l);
	return 0;
}
