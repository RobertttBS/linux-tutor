/* 用 kcmp(2) 問 kernel：父子兩個 task 是不是指向同一個資源。 */
#define _GNU_SOURCE
#include <errno.h>
#include <linux/kcmp.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

static int p[2], q[2];		/* p: 子 → 父 (tid)；q: 父 → 子 (可以結束了) */

static void report_and_wait(void)
{
	char c;
	pid_t tid = syscall(SYS_gettid);

	if (write(p[1], &tid, sizeof(tid)) != sizeof(tid) || read(q[0], &c, 1) != 1)
		_exit(1);
}

static int same(pid_t a, pid_t b, int type)
{
	return syscall(SYS_kcmp, a, b, type, 0, 0) == 0;
}

static void show(const char *how, pid_t tid)
{
	char path[64];
	pid_t me = getpid();

	snprintf(path, sizeof(path), "/proc/%d/task/%d", me, tid);
	printf("ch04 %-8s same_tgid=%d mm=%d files=%d fs=%d sighand=%d\n", how,
	       access(path, F_OK) == 0, same(me, tid, KCMP_VM), same(me, tid, KCMP_FILES),
	       same(me, tid, KCMP_FS), same(me, tid, KCMP_SIGHAND));
}

static pid_t child_tid(void)
{
	pid_t tid;

	if (read(p[0], &tid, sizeof(tid)) != sizeof(tid))
		exit(1);
	return tid;
}

static void release(void)
{
	if (write(q[1], "x", 1) != 1)
		exit(1);
}

static void *thread_fn(void *arg) { report_and_wait(); return NULL; }
static int clone_fn(void *arg) { report_and_wait(); return 0; }

static void trace(const char *file, const char *val)
{
	char path[128];
	FILE *f;

	snprintf(path, sizeof(path), "/sys/kernel/tracing/%s", file);
	f = fopen(path, "w");
	if (!f) { perror(path); exit(1); }
	fputs(val, f);
	fclose(f);
}

int main(void)
{
	static char stack[65536];
	char line[512];
	pthread_t th;
	pid_t pid, tid;
	FILE *f;

	setvbuf(stdout, NULL, _IONBF, 0);
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	trace("events/task/task_newtask/enable", "1");
	if (pipe(p) || pipe(q))
		return 1;

	pid = fork();
	if (!pid) { report_and_wait(); _exit(0); }
	tid = child_tid(); show("fork", tid); release(); waitpid(pid, NULL, 0);

	pthread_create(&th, NULL, thread_fn, NULL);
	tid = child_tid(); show("pthread", tid); release(); pthread_join(th, NULL);

	/* 只給 CLONE_VM：共享位址空間，其他照樣複製 */
	pid = clone(clone_fn, stack + sizeof(stack), CLONE_VM | SIGCHLD, NULL);
	tid = child_tid(); show("CLONE_VM", tid); release(); waitpid(pid, NULL, 0);

	trace("events/task/task_newtask/enable", "0");
	f = fopen("/sys/kernel/tracing/trace", "r");
	while (f && fgets(line, sizeof(line), f)) {
		char *s = strstr(line, "clone_flags=");

		if (s) { s[strcspn(s + 12, " ") + 12] = 0; printf("ch04 %s\n", s); }
	}

	/* 把系統的 thread 上限調到比現有數量低，看 fork 怎麼失敗 */
	f = fopen("/proc/sys/kernel/threads-max", "r");
	if (!f || !fgets(line, sizeof(line), f) || fclose(f))
		return 1;
	f = fopen("/proc/sys/kernel/threads-max", "w");
	if (!f || fputs("20", f) < 0 || fclose(f))
		return 1;
	pid = fork();
	if (!pid)
		_exit(0);
	printf("ch04 threads-max=20: fork=%d errno=%s\n", pid, pid < 0 && errno == EAGAIN ? "EAGAIN" : "other");
	f = fopen("/proc/sys/kernel/threads-max", "w");	/* 改回原值 */
	if (!f || fputs(line, f) < 0 || fclose(f))
		return 1;
	return 0;
}
