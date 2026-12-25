// lab：同樣寫 64 MiB，fault 幾次由你決定。改下面兩行再跑一次。
#include <stdio.h>
#include <sys/mman.h>
#include <sys/resource.h>

#define EXTRA_FLAGS 0              // 改成 MAP_POPULATE 試試
#define ADVICE MADV_NOHUGEPAGE     // 改成 MADV_HUGEPAGE 試試

#define LEN (64UL << 20)

static long faults(void)
{
	struct rusage r;
	getrusage(RUSAGE_SELF, &r);
	return r.ru_minflt + r.ru_majflt;
}

int main(void)
{
	// 多配 2 MiB，讓起點可以對齊到 2 MiB
	char *p = mmap(NULL, LEN + (2UL << 20), PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	p = (char *)(((unsigned long)p + (2UL << 20) - 1) & ~((2UL << 20) - 1));
	madvise(p, LEN, ADVICE);
	long f0 = faults();
	// MAP_POPULATE 要在 mmap() 時給，這裡在原地重新映射一次
	if (EXTRA_FLAGS) {
		mmap(p, LEN, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED | EXTRA_FLAGS, -1, 0);
		f0 = faults();
	}
	for (unsigned long i = 0; i < LEN; i += 4096)
		p[i] = 1;
	printf("ch12 lab: 寫了 %lu 頁，fault %ld 次\n", LEN / 4096, faults() - f0);
	return 0;
}
