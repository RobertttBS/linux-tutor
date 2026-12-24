/* read() 睡在空的 pipe 上時收到訊號：有沒有 SA_RESTART，user 看到的結果不同。 */
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

static volatile sig_atomic_t hits;
static void on_alarm(int sig) { hits++; }

static void run(int flags, const char *name)
{
	int p[2];
	char c = 0;
	struct sigaction sa = { .sa_handler = on_alarm, .sa_flags = flags };

	if (pipe(p) || sigaction(SIGALRM, &sa, NULL))
		return;
	if (fork() == 0) {
		sleep(2);
		(void)!write(p[1], "x", 1);
		_exit(0);
	}
	hits = 0;
	errno = 0;
	alarm(1);
	long r = read(p[0], &c, 1);
	printf("sig %-10s handler 跑了 %d 次，read -> %ld %s\n", name, (int)hits, r,
	       r < 0 ? strerror(errno) : "");
	wait(NULL);
	close(p[0]);
	close(p[1]);
}

int main(void)
{
	run(0, "無旗標");
	run(SA_RESTART, "SA_RESTART");
	return 0;
}
