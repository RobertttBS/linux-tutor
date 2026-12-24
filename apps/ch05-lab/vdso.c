/* 用 seccomp 讓 clock_gettime 這個 syscall 回 EPERM，再看誰還拿得到時間。 */
#define _GNU_SOURCE
#include <errno.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

static void report(const char *what, int r)
{
	printf("vdso %-44s -> %s\n", what, r ? strerror(errno) : "ok");
}

int main(void)
{
	struct sock_filter f[] = {
		BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
		BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_clock_gettime, 0, 1),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
	};
	struct sock_fprog prog = { .len = 4, .filter = f };
	struct timespec ts;

	if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &prog)) {
		perror("seccomp");
		return 1;
	}
	report("syscall(SYS_clock_gettime, MONOTONIC)", syscall(SYS_clock_gettime, CLOCK_MONOTONIC, &ts));
	report("clock_gettime(MONOTONIC)", clock_gettime(CLOCK_MONOTONIC, &ts));
	report("clock_gettime(MONOTONIC_COARSE)", clock_gettime(CLOCK_MONOTONIC_COARSE, &ts));
	report("clock_gettime(PROCESS_CPUTIME_ID)", clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &ts));
	return 0;
}
