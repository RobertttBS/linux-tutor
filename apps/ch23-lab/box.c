// Ch23 的實驗程式：namespace、user namespace、cgroup v2、overlayfs、pivot_root、seccomp。
// 在 QEMU 的 initramfs 裡以 root 執行：/box <項目>
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <sched.h>
#include <signal.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/mman.h>
#include <sys/mount.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/sysmacros.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>

#define CG "/sys/fs/cgroup"

static const char *err(int r) { return r < 0 ? strerrorname_np(errno) : "ok"; }

static int put(const char *path, const char *fmt, ...)
{
	char buf[256];
	va_list ap;
	va_start(ap, fmt);
	int n = vsnprintf(buf, sizeof(buf), fmt, ap);
	va_end(ap);
	int fd = open(path, O_WRONLY);
	if (fd < 0)
		return -1;
	int r = write(fd, buf, n), e = errno;
	close(fd);
	errno = e;
	return r < 0 ? -1 : 0;
}

static char *get(const char *path)
{
	static char buf[4096];
	int fd = open(path, O_RDONLY);
	int n = fd < 0 ? 0 : read(fd, buf, sizeof(buf) - 1);
	if (fd >= 0)
		close(fd);
	if (n < 0)
		n = 0;
	if (n && buf[n - 1] == '\n')
		n--;
	buf[n] = 0;
	return buf;
}

// 取出 "key value" 格式檔案裡某個 key 的值
static long long field(const char *path, const char *key)
{
	char *s = get(path);
	for (char *line = strtok(s, "\n"); line; line = strtok(NULL, "\n")) {
		size_t n = strlen(key);
		if (!strncmp(line, key, n) && (line[n] == ' ' || line[n] == ':'))
			return atoll(line + n + 1);
	}
	return -1;
}

static char *nslink(const char *who, const char *kind)
{
	static char out[4][64];
	static int i;
	char path[64];
	char *b = out[i++ & 3];
	snprintf(path, sizeof(path), "/proc/%s/ns/%s", who, kind);
	ssize_t n = readlink(path, b, 63);
	b[n < 0 ? 0 : n] = 0;
	return b;
}

static int reap(pid_t p)
{
	int st;
	if (waitpid(p, &st, 0) < 0)
		return -1;
	return WIFSIGNALED(st) ? 128 + WTERMSIG(st) : WEXITSTATUS(st);
}

/* ---------------- namespace ---------------- */
static int ns_child(void *arg)
{
	char host[64] = "box";
	sethostname(host, 3);
	gethostname(host, sizeof(host));
	mount("none", "/proc", "proc", 0, NULL);
	printf("child : getpid=%d getppid=%d hostname=%s\n", getpid(), getppid(), host);
	char *s = get("/proc/self/status"), *p = strstr(s, "NSpid:");
	printf("child : /proc/self/status %.*s\n", (int)strcspn(p, "\n"), p);
	int devs = 0;
	for (char *c = get("/proc/net/dev"); (c = strchr(c, ':')); c++)
		devs++;
	printf("child : interfaces in /proc/net/dev=%d\n", devs);
	mkdir("/tmp", 0755);
	mount("none", "/tmp", "tmpfs", 0, NULL);
	close(creat("/tmp/only-in-child", 0644));
	fflush(stdout);
	sleep(2);
	return 0;
}

static void do_ns(void)
{
	static char stack[1 << 16];
	char who[16];
	mkdir("/tmp", 0755);
	// 先把整棵樹設成 private，子行程的掛載才不會傳回來
	mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL);
	int devs = 0;
	for (char *c = get("/proc/net/dev"); (c = strchr(c, ':')); c++)
		devs++;
	printf("parent: getpid=%d interfaces=%d\n", getpid(), devs);
	fflush(stdout);
	pid_t p = clone(ns_child, stack + sizeof(stack),
			CLONE_NEWPID | CLONE_NEWNS | CLONE_NEWUTS | CLONE_NEWNET | SIGCHLD, NULL);
	sleep(1);
	snprintf(who, sizeof(who), "%d", p);
	printf("parent: clone returned %d\n", p);
	const char *kinds[] = { "pid", "mnt", "uts", "net", "ipc", "user", "cgroup" };
	for (int i = 0; i < 7; i++)
		printf("parent: ns/%-6s self=%-20s child=%-20s %s\n", kinds[i],
		       nslink("self", kinds[i]), nslink(who, kinds[i]),
		       strcmp(nslink("self", kinds[i]), nslink(who, kinds[i])) ? "differ" : "same");
	char host[64];
	gethostname(host, sizeof(host));
	printf("parent: hostname=%s /tmp/only-in-child: %s\n", host, err(access("/tmp/only-in-child", F_OK)));
	// setns：加入子行程的 UTS namespace
	char path[64];
	snprintf(path, sizeof(path), "/proc/%d/ns/uts", p);
	int fd = open(path, O_RDONLY);
	int r = setns(fd, CLONE_NEWUTS);
	gethostname(host, sizeof(host));
	printf("parent: setns(uts)=%s hostname=%s\n", err(r), host);
	reap(p);
}

static void do_pidns(void)
{
	// unshare(CLONE_NEWPID) 不換自己的 PID namespace，只換子行程的
	int before = getpid();
	int r = unshare(CLONE_NEWPID);
	printf("unshare(NEWPID)=%s getpid %d -> %d\n", err(r), before, getpid());
	printf("ns/pid=%s ns/pid_for_children=%s\n", nslink("self", "pid"), nslink("self", "pid_for_children"));
	fflush(stdout);
	int fds[2];
	pipe(fds);
	pid_t init = fork();
	if (!init) {
		printf("first child: getpid=%d\n", getpid());
		if (!fork()) {
			// 孫行程：init 死掉時應該一起被殺
			signal(SIGTERM, SIG_IGN);
			sleep(100);
			write(fds[1], "alive", 5);
			_exit(0);
		}
		if (!fork())
			_exit(0);
		sleep(1);
		printf("first child: kill(1, SIGKILL) from inside=%s\n", err(kill(1, SIGKILL)));
		printf("first child: still alive, now exits\n");
		fflush(stdout);
		_exit(0);
	}
	close(fds[1]);
	printf("parent: init exit code=%d\n", reap(init));
	// pipe 的寫端只剩孫行程持有；讀到 EOF 代表它已經死了
	char b[8];
	long long t0 = time(NULL);
	int n = read(fds[0], b, sizeof(b));
	printf("parent: grandchild (ignores SIGTERM, sleeps 100 s) %s after %lld s\n",
	       n == 0 ? "is gone" : "is still alive", (long long)time(NULL) - t0);
	pid_t p = fork();
	if (p == 0)
		_exit(0);
	printf("parent: fork after init died=%s\n", err(p));
}

static void do_prop(void)
{
	mkdir("/shared", 0755);
	mount("none", "/shared", "tmpfs", 0, NULL);
	for (int priv = 0; priv < 2; priv++) {
		char dir[32], mark[48];
		snprintf(dir, sizeof(dir), "/shared/d%d", priv);
		snprintf(mark, sizeof(mark), "%s/mark", dir);
		mkdir(dir, 0755);
		printf("mount --make-shared /shared=%s\n", err(mount(NULL, "/shared", NULL, MS_SHARED, NULL)));
		fflush(stdout);
		pid_t p = fork();
		if (!p) {
			unshare(CLONE_NEWNS);
			if (priv)
				mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL);
			mount("none", dir, "tmpfs", 0, NULL);
			close(creat(mark, 0644));
			_exit(0);
		}
		reap(p);
		printf("child did %s: parent sees %s -> %s\n",
		       priv ? "MS_REC|MS_PRIVATE then mount" : "mount only", mark, err(access(mark, F_OK)));
	}
}

/* ---------------- user namespace ---------------- */
static void show_ids(const char *tag)
{
	char *s = get("/proc/self/status"), *p = strstr(s, "CapEff:");
	printf("%s: uid=%d gid=%d %.*s\n", tag, getuid(), getgid(), (int)strcspn(p, "\n"), p);
}

static void do_user(void)
{
	mkdir("/tmp", 0755);
	chmod("/tmp", 0777);
	setgroups(0, NULL);
	setresgid(1000, 1000, 1000);
	setresuid(1000, 1000, 1000);
	prctl(PR_SET_DUMPABLE, 1);
	show_ids("before");
	printf("before: sethostname=%s\n", err(sethostname("x", 1)));
	int r = unshare(CLONE_NEWUSER);
	printf("unshare(NEWUSER) as uid 1000=%s\n", err(r));
	show_ids("unmapped");
	printf("sethostname (UTS ns still owned by init userns)=%s\n", err(sethostname("x", 1)));
	r = unshare(CLONE_NEWUTS);
	printf("unshare(NEWUTS)=%s sethostname=%s\n", err(r), err(sethostname("x", 1)));
	printf("write uid_map '0 0 1' (someone else's uid)=%s\n", err(put("/proc/self/uid_map", "0 0 1\n")));
	printf("write uid_map '0 1000 1'=%s\n", err(put("/proc/self/uid_map", "0 1000 1\n")));
	printf("write uid_map again=%s\n", err(put("/proc/self/uid_map", "0 1000 1\n")));
	printf("write gid_map before setgroups=deny: %s\n", err(put("/proc/self/gid_map", "0 1000 1\n")));
	printf("write setgroups deny=%s\n", err(put("/proc/self/setgroups", "deny")));
	printf("write gid_map '0 1000 1'=%s\n", err(put("/proc/self/gid_map", "0 1000 1\n")));
	show_ids("mapped");
	printf("mknod char device=%s\n", err(mknod("/tmp/dev", S_IFCHR | 0600, makedev(1, 3))));
	int fd = creat("/tmp/f", 0644);
	struct stat st;
	fstat(fd, &st);
	printf("new file owner seen inside=%u\n", st.st_uid);
	printf("chown /tmp/f to uid 1 (unmapped)=%s\n", err(fchown(fd, 1, -1)));
	fstat(open("/proc/1", O_RDONLY), &st);
	printf("owner of /proc/1 (host root) seen inside=%u\n", st.st_uid);
	// 繼承來的掛載點在新 user namespace 的 mount namespace 裡是鎖住的
	printf("unshare(NEWNS)=%s\n", err(unshare(CLONE_NEWNS)));
	printf("umount inherited /proc=%s\n", err(umount2("/proc", 0)));
	mount("none", "/tmp", "tmpfs", 0, NULL);
	printf("umount own tmpfs on /tmp=%s\n", err(umount2("/tmp", 0)));
}

/* ---------------- cgroup ---------------- */
static void cg_setup(void)
{
	mount("none", CG, "cgroup2", 0, NULL);
	put(CG "/cgroup.subtree_control", "+cpu +memory +pids");
}

static void cg_join(const char *g)
{
	char path[128];
	snprintf(path, sizeof(path), CG "/%s/cgroup.procs", g);
	if (put(path, "0"))
		perror(path);
}

static void do_cg(void)
{
	cg_setup();
	printf("root subtree_control: %s\n", get(CG "/cgroup.subtree_control"));
	mkdir(CG "/a", 0755);
	printf("a/cgroup.controllers: %s\n", get(CG "/a/cgroup.controllers"));
	fflush(stdout);
	pid_t p = fork();
	if (!p) {
		cg_join("a");
		printf("child /proc/self/cgroup: %s\n", get("/proc/self/cgroup"));
		printf("a has a process; enable +memory on a=%s\n", err(put(CG "/a/cgroup.subtree_control", "+memory")));
		mkdir(CG "/a/leaf", 0755);
		cg_join("a/leaf");
		printf("moved to a/leaf; enable +memory on a=%s\n", err(put(CG "/a/cgroup.subtree_control", "+memory")));
		printf("move a process back into a=%s\n", err(put(CG "/a/cgroup.procs", "0")));
		printf("a/leaf has memory.max: %s\n", err(access(CG "/a/leaf/memory.max", F_OK)));
		printf("a/leaf has cpu.max (cpu not enabled on a): %s\n", err(access(CG "/a/leaf/cpu.max", F_OK)));
		int r = unshare(CLONE_NEWCGROUP);
		printf("unshare(NEWCGROUP)=%s /proc/self/cgroup: %s\n", err(r), get("/proc/self/cgroup"));
		_exit(0);
	}
	reap(p);
	mkdir(CG "/p", 0755);
	put(CG "/p/pids.max", "3");
	fflush(stdout);
	p = fork();
	if (!p) {
		cg_join("p");
		int made = 0;
		pid_t kid[8];
		for (int i = 0; i < 8; i++) {
			kid[i] = fork();
			if (kid[i] < 0) {
				printf("pids.max=3: fork #%d=%s after %d children\n", i + 1, err(kid[i]), made);
				break;
			}
			if (!kid[i]) {
				pause();
				_exit(0);
			}
			made++;
		}
		for (int i = 0; i < made; i++)
			kill(kid[i], SIGKILL);
		while (wait(NULL) > 0)
			;
		_exit(0);
	}
	reap(p);
	// 有行程的 cgroup 直接開控制器：threaded 的可以，domain 的不行
	const char *ctl[] = { "pids", "cpu", "memory" };
	for (int i = 0; i < 3; i++) {
		char dir[64], file[96], val[16];
		snprintf(dir, sizeof(dir), CG "/t-%s", ctl[i]);
		mkdir(dir, 0755);
		fflush(stdout);
		p = fork();
		if (!p) {
			cg_join(dir + sizeof(CG));
			snprintf(file, sizeof(file), "%s/cgroup.subtree_control", dir);
			snprintf(val, sizeof(val), "+%s", ctl[i]);
			printf("%s with a process: enable %s=%s", dir + sizeof(CG), val, err(put(file, "%s", val)));
			snprintf(file, sizeof(file), "%s/cgroup.type", dir);
			printf(" cgroup.type=%s\n", get(file));
			if (i < 2) {
				snprintf(file, sizeof(file), "%s/cgroup.subtree_control", dir);
				printf("%s then enable +memory=%s\n", dir + sizeof(CG), err(put(file, "+memory")));
			}
			_exit(0);
		}
		reap(p);
	}
}

static void spin(void)
{
	for (volatile unsigned long i = 0;; i++)
		;
}

static void do_cpu(void)
{
	cpu_set_t one;
	CPU_ZERO(&one);
	CPU_SET(1, &one);
	cg_setup();
	// 1) cpu.weight：兩組各一個忙迴圈，綁在同一顆 CPU
	mkdir(CG "/w100", 0755);
	mkdir(CG "/w300", 0755);
	put(CG "/w300/cpu.weight", "300");
	pid_t kid[2];
	const char *g[] = { "w100", "w300" };
	fflush(stdout);
	for (int i = 0; i < 2; i++) {
		kid[i] = fork();
		if (!kid[i]) {
			sched_setaffinity(0, sizeof(one), &one);
			cg_join(g[i]);
			spin();
		}
	}
	sleep(4);
	long long a = field(CG "/w100/cpu.stat", "usage_usec"), b = field(CG "/w300/cpu.stat", "usage_usec");
	for (int i = 0; i < 2; i++) {
		kill(kid[i], SIGKILL);
		reap(kid[i]);
	}
	printf("cpu.weight 100 vs 300 on one CPU: usage_usec %lld vs %lld (ratio %.1f)\n", a, b, (double)b / a);
	// 2) cpu.max：20 ms / 100 ms
	mkdir(CG "/q", 0755);
	printf("write cpu.max '20000 100000'=%s\n", err(put(CG "/q/cpu.max", "20000 100000")));
	fflush(stdout);
	pid_t p = fork();
	if (!p) {
		cg_join("q");
		spin();
	}
	sleep(1);
	long long u0 = field(CG "/q/cpu.stat", "usage_usec");
	struct timespec t0, t1;
	clock_gettime(CLOCK_MONOTONIC, &t0);
	sleep(3);
	long long u1 = field(CG "/q/cpu.stat", "usage_usec");
	clock_gettime(CLOCK_MONOTONIC, &t1);
	long long wall = (t1.tv_sec - t0.tv_sec) * 1000000 + (t1.tv_nsec - t0.tv_nsec) / 1000;
	printf("cpu.max 20000/100000: used %.0f%% of one CPU\n", 100.0 * (u1 - u0) / wall);
	printf("cpu.stat nr_periods=%lld", field(CG "/q/cpu.stat", "nr_periods"));
	printf(" nr_throttled=%lld", field(CG "/q/cpu.stat", "nr_throttled"));
	printf(" throttled_usec=%lld\n", field(CG "/q/cpu.stat", "throttled_usec"));
	kill(p, SIGKILL);
	reap(p);
}

static void touch(size_t mib)
{
	size_t n = mib << 20;
	char *m = mmap(NULL, n, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	for (size_t off = 0; off < n; off += 4096)
		m[off] = 1;
}

static long long now_ms(void)
{
	struct timespec t;
	clock_gettime(CLOCK_MONOTONIC, &t);
	return t.tv_sec * 1000LL + t.tv_nsec / 1000000;
}

static void events(const char *g)
{
	char path[128];
	snprintf(path, sizeof(path), CG "/%s/memory.events", g);
	printf("%s memory.events:", g);
	printf(" high=%lld", field(path, "high"));
	printf(" max=%lld", field(path, "max"));
	printf(" oom=%lld", field(path, "oom"));
	printf(" oom_kill=%lld", field(path, "oom_kill"));
	printf(" oom_group_kill=%lld\n", field(path, "oom_group_kill"));
}

// 在 cgroup g 裡碰 mib MiB 的匿名記憶體
static void run_in(const char *g, int mib)
{
	fflush(stdout);
	long long t0 = now_ms();
	pid_t p = fork();
	if (!p) {
		cg_join(g);
		touch(mib);
		char path[128];
		snprintf(path, sizeof(path), CG "/%s/memory.current", g);
		printf("%s: touched %d MiB, memory.current=%lld MiB\n", g, mib, atoll(get(path)) >> 20);
		fflush(stdout);
		_exit(0);
	}
	int st = reap(p);
	printf("%s: exit=%d%s, %lld ms\n", g, st, st == 137 ? " (SIGKILL)" : "", now_ms() - t0);
}

static void do_mem(const char *only)
{
	cg_setup();
	if (!only || !strcmp(only, "high")) {
		mkdir(CG "/free", 0755);
		run_in("free", 24);
		mkdir(CG "/high", 0755);
		put(CG "/high/memory.high", "16M");
		run_in("high", 24);
		events("high");
	}
	if (!only || !strcmp(only, "max")) {
		mkdir(CG "/max", 0755);
		put(CG "/max/memory.max", "16M");
		run_in("max", 24);
		events("max");
	}
	if (!only || !strcmp(only, "file")) {
		// 超過上限的是 page cache：回收得掉
		mkdir("/disk", 0755);
		mount("none", "/disk", "tmpfs", 0, NULL);
		mkdir(CG "/file", 0755);
		put(CG "/file/memory.max", "16M");
		fflush(stdout);
		if (mkdir("/ext", 0755) == 0 && mount("/dev/vda", "/ext", "ext4", MS_RDONLY, NULL) == 0) {
			pid_t p = fork();
			if (!p) {
				cg_join("file");
				static char buf[1 << 16];
				int fd = open("/ext/big", O_RDONLY);
				long long total = 0;
				ssize_t n;
				while ((n = read(fd, buf, sizeof(buf))) > 0)
					total += n;
				printf("file: read %lld MiB, memory.current=%lld MiB\n", total >> 20, atoll(get(CG "/file/memory.current")) >> 20);
				_exit(0);
			}
			printf("file: exit=%d\n", reap(p));
			events("file");
		}
	}
	if (!only || !strcmp(only, "group")) {
		mkdir(CG "/grp", 0755);
		put(CG "/grp/memory.max", "16M");
		put(CG "/grp/memory.oom.group", "1");
		fflush(stdout);
		pid_t idle = fork();
		if (!idle) {
			cg_join("grp");
			pause();
			_exit(0);
		}
		sleep(1);
		run_in("grp", 24);
		printf("grp: idle bystander exit=%d\n", reap(idle));
		events("grp");
	}
}

/* ---------------- rootfs 與 seccomp ---------------- */
static void show_upper(const char *name)
{
	char path[128];
	struct stat st;
	snprintf(path, sizeof(path), "/ovl/upper/%s", name);
	if (lstat(path, &st)) {
		printf("  upper/%s: (none)\n", name);
		return;
	}
	if (S_ISCHR(st.st_mode))
		printf("  upper/%s: char device %u,%u (whiteout)\n", name, major(st.st_rdev), minor(st.st_rdev));
	else
		printf("  upper/%s: regular file, %lld bytes\n", name, (long long)st.st_size);
}

static void do_rootfs(void)
{
	mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL);
	mkdir("/ovl", 0755);
	mount("none", "/ovl", "tmpfs", 0, NULL);
	const char *d[] = { "/ovl/lower", "/ovl/lower/bin", "/ovl/lower/proc", "/ovl/lower/oldroot",
			    "/ovl/upper", "/ovl/work", "/ovl/merged" };
	for (int i = 0; i < 7; i++)
		mkdir(d[i], 0755);
	int fd = creat("/ovl/lower/a", 0644);
	write(fd, "from lower\n", 11);
	close(fd);
	close(creat("/ovl/lower/b", 0644));
	system("cp /bin/busybox /ovl/lower/bin/ && ln -s busybox /ovl/lower/bin/ls");
	int r = mount("overlay", "/ovl/merged", "overlay", 0,
		      "lowerdir=/ovl/lower,upperdir=/ovl/upper,workdir=/ovl/work");
	printf("mount overlay=%s\n", err(r));
	close(open("/ovl/merged/a", O_RDONLY));
	printf("after open(O_RDONLY) of a:\n");
	show_upper("a");
	fd = open("/ovl/merged/a", O_WRONLY | O_APPEND);
	printf("after open(O_WRONLY) of a, before any write:\n");
	show_upper("a");
	close(fd);
	unlink("/ovl/merged/b");
	printf("after unlink b:\n");
	show_upper("b");
	printf("  lower/b still there: %s\n", err(access("/ovl/lower/b", F_OK)));
	fflush(stdout);
	pid_t p = fork();
	if (!p) {
		unshare(CLONE_NEWNS | CLONE_NEWPID);
		pid_t q = fork();
		if (q) {
			reap(q);
			_exit(0);
		}
		chdir("/ovl/merged");
		r = syscall(SYS_pivot_root, ".", "oldroot");
		printf("pivot_root=%s\n", err(r));
		chdir("/");
		mount("none", "/proc", "proc", 0, NULL);
		printf("umount2(/oldroot, MNT_DETACH)=%s\n", err(umount2("/oldroot", MNT_DETACH)));
		printf("in new root: /ovl exists=%s, /oldroot/bin exists=%s, getpid=%d\n",
		       err(access("/ovl", F_OK)), err(access("/oldroot/bin", F_OK)), getpid());
		int lines = 0;
		for (char *c = get("/proc/self/mountinfo"); *c; c++)
			lines += *c == '\n';
		printf("mounts visible in new root=%d\n", lines + 1);
		_exit(0);
	}
	reap(p);
}

// deny mkdirat（回 EPERM），其他放行
static int deny_mkdir(void)
{
	struct sock_filter f[] = {
		BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
		BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_AARCH64, 1, 0),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
		BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
		BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_mkdirat, 0, 1),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
	};
	struct sock_fprog prog = { .len = sizeof(f) / sizeof(f[0]), .filter = f };
	return syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, 0, &prog);
}

static void do_seccomp(void)
{
	mkdir("/tmp", 0755);
	chmod("/tmp", 0777);
	fflush(stdout);
	pid_t p = fork();
	if (!p) {
		setresuid(1000, 1000, 1000);
		printf("uid 1000 install filter without no_new_privs=%s\n", err(deny_mkdir()));
		prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
		printf("after PR_SET_NO_NEW_PRIVS=%s\n", err(deny_mkdir()));
		printf("mkdir=%s\n", err(mkdir("/tmp/x", 0755)));
		printf("getpid ok=%d\n", getpid() > 0);
		char *s = get("/proc/self/status"), *q = strstr(s, "Seccomp:");
		printf("%.*s\n", (int)strcspn(q, "\n"), q);
		fflush(stdout);
		if (!fork()) {
			printf("child of filtered task: mkdir=%s\n", err(mkdir("/tmp/y", 0755)));
			_exit(0);
		}
		wait(NULL);
		_exit(0);
	}
	reap(p);
}

int main(int argc, char **argv)
{
	setvbuf(stdout, NULL, _IOLBF, 0);
	const char *m = argc > 1 ? argv[1] : "ns";
	if (!strcmp(m, "ns")) do_ns();
	else if (!strcmp(m, "pidns")) do_pidns();
	else if (!strcmp(m, "prop")) do_prop();
	else if (!strcmp(m, "user")) do_user();
	else if (!strcmp(m, "cg")) do_cg();
	else if (!strcmp(m, "cpu")) do_cpu();
	else if (!strcmp(m, "mem")) do_mem(argc > 2 ? argv[2] : NULL);
	else if (!strcmp(m, "rootfs")) do_rootfs();
	else if (!strcmp(m, "seccomp")) do_seccomp();
	else return 2;
	return 0;
}
