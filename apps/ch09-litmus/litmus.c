// 使用者空間 litmus 測試。直接在 VM 上跑（真的 arm64 CPU，不是 QEMU TCG）。
// gcc -O2 -static -pthread -o litmus litmus.c && ./litmus
#define _GNU_SOURCE
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <stdio.h>

#define N 2000000

static _Alignas(128) atomic_int x;
static _Alignas(128) atomic_int y;
static _Alignas(128) int r0, r1;
static _Alignas(128) atomic_int start, done;
static int mode;	/* 0 SB relaxed, 1 SB + dmb ish, 2 MP relaxed, 3 MP release/acquire */

#define RD(v)      atomic_load_explicit(&v, memory_order_relaxed)
#define WR(v, n)   atomic_store_explicit(&v, n, memory_order_relaxed)
#define mb()       __asm__ __volatile__("dmb ish" ::: "memory")
#define barrier()  __asm__ __volatile__("" ::: "memory")

static void pin(int cpu)
{
	cpu_set_t s;

	CPU_ZERO(&s);
	CPU_SET(cpu, &s);
	pthread_setaffinity_np(pthread_self(), sizeof(s), &s);
}

static void body0(void)
{
	switch (mode) {
	case 0: WR(x, 1); barrier(); r0 = RD(y); break;
	case 1: WR(x, 1); mb(); r0 = RD(y); break;
	case 2: WR(x, 1); barrier(); WR(y, 1); break;
	case 3: WR(x, 1); atomic_store_explicit(&y, 1, memory_order_release); break;
	}
}

static void body1(void)
{
	switch (mode) {
	case 0: WR(y, 1); barrier(); r1 = RD(x); break;
	case 1: WR(y, 1); mb(); r1 = RD(x); break;
	case 2: r0 = RD(y); barrier(); r1 = RD(x); break;
	case 3: r0 = atomic_load_explicit(&y, memory_order_acquire); r1 = RD(x); break;
	}
}

static void *thread1(void *arg)
{
	int i;

	pin(1);
	for (i = 1; i <= 4 * N; i++) {
		while (atomic_load_explicit(&start, memory_order_acquire) != i)
			;
		body1();
		atomic_store_explicit(&done, i, memory_order_release);
	}
	return NULL;
}

int main(void)
{
	static const char *const name[] = {
		"SB  只有 compiler barrier", "SB  中間加 dmb ish",
		"MP  只有 compiler barrier", "MP  release / acquire" };
	static const char *const bad[] = { "r0=0 r1=0", "r0=0 r1=0", "r0=1 r1=0", "r0=1 r1=0" };
	pthread_t t;
	int i, it = 0;

	pin(0);
	pthread_create(&t, NULL, thread1, NULL);
	for (mode = 0; mode < 4; mode++) {
		long hit = 0;

		for (i = 0; i < N; i++) {
			WR(x, 0);
			WR(y, 0);
			atomic_store_explicit(&start, ++it, memory_order_release);
			body0();
			while (atomic_load_explicit(&done, memory_order_acquire) != it)
				;
			if (mode < 2 ? (r0 == 0 && r1 == 0) : (r0 == 1 && r1 == 0))
				hit++;
		}
		printf("%-28s %s : %ld / %d\n", name[mode], bad[mode], hit, N);
	}
	pthread_join(t, NULL);
	return 0;
}
