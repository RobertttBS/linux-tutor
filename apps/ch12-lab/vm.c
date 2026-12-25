// ch12 量測程式。用法：vm <vma|fault|path|segv|cow|cow-cpu0|swap|rmap|tlb>
#define _GNU_SOURCE
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <setjmp.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/resource.h>
#include <sys/swap.h>
#include <sys/wait.h>
#include <unistd.h>

#ifndef MADV_PAGEOUT
#define MADV_PAGEOUT 21
#endif
#define MB (1UL << 20)
#define PG 4096UL
#define die(x) do { perror(x); exit(1); } while (0)

static long minflt(void) { struct rusage r; getrusage(RUSAGE_SELF, &r); return r.ru_minflt; }
static long majflt(void) { struct rusage r; getrusage(RUSAGE_SELF, &r); return r.ru_majflt; }

static uint64_t rd64(const char *path, uint64_t index)
{
	uint64_t v = 0;
	int fd = open(path, O_RDONLY);
	if (fd < 0 || pread(fd, &v, 8, index * 8) != 8) die(path);
	close(fd);
	return v;
}
static uint64_t pagemap(void *p) { return rd64("/proc/self/pagemap", (uintptr_t)p / PG); }
static uint64_t pfn(void *p) { uint64_t e = pagemap(p); return e >> 63 ? e & ((1ULL << 55) - 1) : 0; }
static uint64_t mapcount(void *p) { return rd64("/proc/kpagecount", pfn(p)); }
static int is_zero(void *p) { return rd64("/proc/kpageflags", pfn(p)) >> 24 & 1; }
static int on_lru(void *p) { return rd64("/proc/kpageflags", pfn(p)) >> 5 & 1; }
static int pin_cpu0;

// 回傳含有 addr 的 VMA 在 /proc/self/smaps 裡的某個欄位（kB）
static long smaps(void *addr, const char *key)
{
	char line[256];
	unsigned long s, e;
	long val = -1;
	int in = 0;
	FILE *f = fopen("/proc/self/smaps", "r");
	while (fgets(line, sizeof line, f)) {
		if (sscanf(line, "%lx-%lx ", &s, &e) == 2)
			in = (uintptr_t)addr >= s && (uintptr_t)addr < e;
		else if (in && !strncmp(line, key, strlen(key)))
			sscanf(line + strlen(key), " %ld", &val);
	}
	fclose(f);
	return val;
}

// 印出和 [base, base+len) 重疊的 VMA
static void maps(const char *what, char *base, size_t len)
{
	char line[256], perm[8];
	unsigned long s, e, lo = (uintptr_t)base, hi = lo + len;
	int n = 0;
	FILE *f = fopen("/proc/self/maps", "r");
	printf("ch12 vma %s:", what);
	while (fgets(line, sizeof line, f))
		if (sscanf(line, "%lx-%lx %7s", &s, &e, perm) == 3 && s < hi && e > lo) {
			printf(" [%ld..%ld %s]", (long)((s > lo ? s : lo) - lo) / 1024,
			       (long)((e < hi ? e : hi) - lo) / 1024, perm);
			n++;
		}
	printf(" count=%d\n", n);
	fclose(f);
}

static char *anon(size_t len, int flags)
{
	char *p = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_ANONYMOUS | flags, -1, 0);
	if (p == MAP_FAILED) die("mmap");
	return p;
}
// 前後各留一個 PROT_NONE 的洞，讓這塊不會和鄰居併成同一個 VMA；起點對齊 2 MiB
static char *isolated(size_t len)
{
	char *r = mmap(NULL, len + 4 * MB, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	if (r == MAP_FAILED) die("reserve");
	char *p = (char *)(((uintptr_t)r + 2 * MB) & ~(2 * MB - 1));
	if (mmap(p, len, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED, -1, 0) == MAP_FAILED) die("fixed");
	return p;
}

static void t_vma(void)
{
	size_t len = 64 * PG;
	char *p = isolated(len);
	maps("after mmap", p, len);
	printf("ch12 vma rss after mmap = %ld kB, size = %ld kB\n", smaps(p, "Rss:"), smaps(p, "Size:"));
	mprotect(p + 16 * PG, 16 * PG, PROT_READ);
	maps("after mprotect", p, len);
	mprotect(p + 16 * PG, 16 * PG, PROT_READ | PROT_WRITE);
	maps("mprotect back", p, len);
	munmap(p + 16 * PG, 16 * PG);
	maps("after munmap", p, len);
}

static void touch_read(char *p, size_t len) { for (size_t i = 0; i < len; i += PG) (void)*(volatile char *)(p + i); }
static void touch_write(char *p, size_t len) { for (size_t i = 0; i < len; i += PG) p[i] = 1; }

#define STEP(name, p, stmt) do { long f0 = minflt(); stmt; long f1 = minflt(); \
	printf("ch12 fault %-26s faults=%-4ld rss=%ld kB anon=%ld kB\n", name, f1 - f0, smaps(p, "Rss:"), smaps(p, "Anonymous:")); } while (0)

static void t_fault(void)
{
	size_t len = 4 * MB;
	char *p = isolated(len);
	madvise(p, len, MADV_NOHUGEPAGE);
	(void)minflt();
	STEP("anon read 1024 pages", p, touch_read(p, len));
	printf("ch12 fault page0 zero=%d page1 zero=%d same_pfn=%d\n", is_zero(p), is_zero(p + PG), pfn(p) == pfn(p + PG));
	STEP("anon write 1024 pages", p, touch_write(p, len));
	printf("ch12 fault page0 zero=%d same_pfn=%d\n", is_zero(p), pfn(p) == pfn(p + PG));

	char *h = isolated(len);
	madvise(h, len, MADV_HUGEPAGE);
	STEP("anon write, MADV_HUGEPAGE", h, touch_write(h, len));

	static char buf[PG];
	int fd = open("/f", O_RDWR | O_CREAT | O_TRUNC, 0600);
	for (int i = 0; i < 1024; i++) if (write(fd, buf, PG) != PG) die("write");
	char *f = mmap(NULL, len, PROT_READ, MAP_SHARED, fd, 0);
	STEP("file shared read", f, touch_read(f, len));
	char *w = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_PRIVATE, fd, 0);
	STEP("file private write", w, touch_write(w, len));
	char *s = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
	STEP("file shared write", s, touch_write(s, len));
}

static sigjmp_buf jb;
static int last_code;
static void on_segv(int sig, siginfo_t *si, void *uc) { last_code = si->si_code; siglongjmp(jb, 1); }
static void probe(const char *what, volatile char *p, int write)
{
	last_code = 0;
	if (!sigsetjmp(jb, 1)) { if (write) *p = 1; else (void)*p; }
	printf("ch12 segv %-28s si_code=%d\n", what, last_code);
}
static void t_segv(void)
{
	struct sigaction sa = { .sa_sigaction = on_segv, .sa_flags = SA_SIGINFO };
	sigaction(SIGSEGV, &sa, NULL);
	char *p = isolated(4 * PG);
	mprotect(p, PG, PROT_READ);
	munmap(p + 2 * PG, PG);
	probe("read PROT_READ page", p, 0);
	probe("write PROT_READ page", p, 1);
	probe("read unmapped hole", p + 2 * PG, 0);
}

static void show(const char *who, const char *name, char *p)
{
	printf("ch12 cow %-30s %s pfn=%#lx mapcount=%lu\n", who, name, (unsigned long)pfn(p), (unsigned long)mapcount(p));
}
static void t_cow(void)
{
	if (pin_cpu0) { cpu_set_t s; CPU_ZERO(&s); CPU_SET(0, &s); sched_setaffinity(0, sizeof s, &s); }
	char *p = isolated(4 * PG);
	madvise(p, 4 * PG, MADV_NOHUGEPAGE);
	touch_write(p, 4 * PG);
	int a[2], b[2];
	char c;
	if (pipe(a) || pipe(b)) die("pipe");
	show("parent before fork", "A", p);
	fflush(stdout);
	pid_t pid = fork();
	if (!pid) {
		show("child after fork", "A", p);
		long f = minflt(); p[0] = 2; f = minflt() - f;
		show("child after write A", "A", p);
		printf("ch12 cow child write A faults=%ld\n", f);
		show("child", "B", p + PG);
		fflush(stdout);
		write(a[1], "x", 1);
		read(b[0], &c, 1);      // 等父行程寫完 B
		show("child after parent wrote B", "B", p + PG);
		printf("ch12 cow child B on_lru=%d\n", on_lru(p + PG));
		f = minflt(); p[PG] = 3; f = minflt() - f;
		show("child after write B", "B", p + PG);
		printf("ch12 cow child write B faults=%ld\n", f);
		fflush(stdout);
		_exit(0);
	}
	read(a[0], &c, 1);
	show("parent after child wrote A", "A", p);
	uint64_t before = pfn(p);
	long f = minflt(); p[0] = 4; f = minflt() - f;
	printf("ch12 cow parent write A: faults=%ld same_pfn=%d\n", f, before == pfn(p));
	before = pfn(p + PG);
	show("parent before write B", "B", p + PG);
	f = minflt(); p[PG] = 5; f = minflt() - f;
	printf("ch12 cow parent write B: faults=%ld same_pfn=%d\n", f, before == pfn(p + PG));
	fflush(stdout);
	write(b[1], "x", 1);
	waitpid(pid, NULL, 0);
	before = pfn(p + 2 * PG);
	show("parent after child exit", "C", p + 2 * PG);
	f = minflt(); p[2 * PG] = 6; f = minflt() - f;
	printf("ch12 cow parent write C: faults=%ld same_pfn=%d\n", f, before == pfn(p + 2 * PG));
}

static void cached(void)
{
	char line[128];
	FILE *f = fopen("/proc/meminfo", "r");
	while (fgets(line, sizeof line, f))
		if (!strncmp(line, "SwapCached:", 11)) printf("ch12 swap %s", line);
	fclose(f);
}
static void t_swap(void)
{
	mkdir("/dev", 0755);
	if (system("mkswap /dev/vda >/dev/null && swapon /dev/vda")) die("swapon");
	size_t len = 64 * PG;
	char *p = isolated(len);
	madvise(p, len, MADV_NOHUGEPAGE);
	for (size_t i = 0; i < 64; i++) p[i * PG] = i + 1;
	printf("ch12 swap before pageout: present=%lu swapped=%lu\n", (unsigned long)(pagemap(p) >> 63), (unsigned long)(pagemap(p) >> 62 & 1));
	if (madvise(p, len, MADV_PAGEOUT)) die("pageout");
	uint64_t e = pagemap(p);
	printf("ch12 swap after pageout:  present=%lu swapped=%lu swap_type=%lu rss=%ld kB swap=%ld kB\n",
	       (unsigned long)(e >> 63), (unsigned long)(e >> 62 & 1), (unsigned long)(e & 31), smaps(p, "Rss:"), smaps(p, "Swap:"));
	cached();
	long mi = minflt(), ma = majflt();
	int ok = 1;
	for (size_t i = 0; i < 64; i++) ok &= p[i * PG] == (char)(i + 1);
	printf("ch12 swap read back: ok=%d minflt=%ld majflt=%ld rss=%ld kB swap=%ld kB\n",
	       ok, minflt() - mi, majflt() - ma, smaps(p, "Rss:"), smaps(p, "Swap:"));
	// 第二輪：上一輪的寫回已經完成，這次換出能把頁真的放掉
	sleep(1);
	if (madvise(p, len, MADV_PAGEOUT)) die("pageout");
	cached();
	mi = minflt(), ma = majflt();
	for (size_t i = 0; i < 64; i++) ok &= p[i * PG] == (char)(i + 1);
	printf("ch12 swap round2 read back: ok=%d minflt=%ld majflt=%ld\n", ok, minflt() - mi, majflt() - ma);
}

#define T "/sys/kernel/tracing"
static void put(const char *path, const char *s)
{
	int fd = open(path, O_WRONLY);
	if (fd < 0 || write(fd, s, strlen(s)) < 0) die(path);
	close(fd);
}
static void t_rmap(void)
{
	mount("t", T, "tracefs", 0, NULL);
	mount("c", "/sys/fs/cgroup", "cgroup2", 0, NULL);
	put("/sys/fs/cgroup/cgroup.subtree_control", "+memory");
	mkdir("/sys/fs/cgroup/t", 0755);
	char pid[16];
	sprintf(pid, "%d", getpid());
	put("/sys/fs/cgroup/t/cgroup.procs", pid);
	if (system("mkswap /dev/vda >/dev/null && swapon /dev/vda")) die("swapon");
	size_t len = 4 * PG;
	char *p = isolated(len);
	madvise(p, len, MADV_NOHUGEPAGE);
	touch_write(p, len);
	int go[2];
	char c;
	if (pipe(go)) die("pipe");
	for (int i = 0; i < 4; i++)
		if (!fork()) { close(go[1]); read(go[0], &c, 1); _exit(0); }
	close(go[0]);
	printf("ch12 rmap after 4 forks: present=%lu mapcount=%lu\n", (unsigned long)(pagemap(p) >> 63), (unsigned long)mapcount(p));
	uint64_t page = pfn(p);
	if (system("echo try_to_unmap try_to_unmap_one rmap_walk_anon try_to_unmap_flush >" T "/set_ftrace_filter")) die("filter");
	put(T "/current_tracer", "function");
	int n;
	for (n = 0; n < 8 && (pagemap(p) >> 63); n++) {
		int fd = open("/sys/fs/cgroup/t/memory.reclaim", O_WRONLY);
		(void)!write(fd, "64M", 3);
		close(fd);
	}
	put(T "/tracing_on", "0");
	uint64_t e = pagemap(p);
	printf("ch12 rmap after reclaim: present=%lu swapped=%lu\n", (unsigned long)(e >> 63), (unsigned long)(e >> 62 & 1));
	printf("ch12 rmap old pfn mapcount=%lu\n", (unsigned long)rd64("/proc/kpagecount", page));
	fflush(stdout);
	if (system("awk '!/^#/ {print $(NF-1)}' " T "/trace | sort | uniq -c | sed 's/^ */ch12 rmap calls /'")) die("awk");
	close(go[1]);
	while (wait(NULL) > 0) ;
}

static void dump_trace(const char *name);
// 每次只做一個存取，印出這次 fault 依序進了哪些函式（function tracer）
static void path1(const char *name, volatile char *p, int write)
{
	put(T "/trace", "\n");
	put(T "/tracing_on", "1");
	if (write) *p = 1; else (void)*p;
	put(T "/tracing_on", "0");
	dump_trace(name);
}
static void dump_trace(const char *name)
{
	char line[256], fn[64];
	FILE *f = fopen(T "/trace", "r");
	printf("ch12 path %-22s:", name);
	while (fgets(line, sizeof line, f)) {
		char *q = strstr(line, " <-");
		if (line[0] == '#' || !q) continue;
		*q = 0;
		snprintf(fn, sizeof fn, "%s", strrchr(line, ' ') + 1);
		printf(" %s", fn);
	}
	printf("\n");
	fclose(f);
}
static void t_path(void)
{
	mount("t", T, "tracefs", 0, NULL);
	if (system("mkswap /dev/vda >/dev/null && swapon /dev/vda")) die("swapon");
	static char buf[PG];
	int fd = open("/f", O_RDWR | O_CREAT | O_TRUNC, 0600);
	for (int i = 0; i < 64; i++) if (write(fd, buf, PG) != PG) die("write");
	char *a = isolated(16 * PG);
	madvise(a, 16 * PG, MADV_NOHUGEPAGE);
	char *fs = mmap(NULL, 16 * PG, PROT_READ, MAP_SHARED, fd, 0);
	char *fp = mmap(NULL, 16 * PG, PROT_READ | PROT_WRITE, MAP_PRIVATE, fd, 16 * PG);
	char pid[64];
	sprintf(pid, "echo %d >" T "/set_ftrace_pid", getpid());
	if (system(pid)) die("pid");
	if (system("for f in lock_vma_under_rcu lock_mm_and_find_vma __anon_vma_prepare vma_alloc_folio_noprof "
		   "folio_add_new_anon_rmap do_wp_page wp_page_reuse ptep_clear_flush __do_fault filemap_map_pages "
		   "finish_fault set_pte_range do_swap_page swapin_readahead folio_put_swap; do "
		   "echo $f >>" T "/set_ftrace_filter 2>/dev/null || echo ch12 path not traceable: $f; done")) die("filter");
	put(T "/tracing_on", "0");
	put(T "/current_tracer", "function");
	path1("anon write (new VMA)", a, 1);
	path1("anon write", a + PG, 1);
	path1("anon read", a + 2 * PG, 0);
	path1("write after read", a + 2 * PG, 1);
	path1("file shared read", fs, 0);
	path1("file private write", fp, 1);
	madvise(a, PG, MADV_PAGEOUT);
	path1("read after pageout", a, 0);
	// 核心自己寫使用者記憶體（read() 的目的地還沒有頁）
	put(T "/trace", "\n");
	put(T "/tracing_on", "1");
	if (pread(fd, a + 5 * PG, 16, 0) != 16) die("pread");
	put(T "/tracing_on", "0");
	dump_trace("read() into new page");
	path1("stack growth", (volatile char *)__builtin_frame_address(0) - 256 * 1024, 1);
}

static volatile int stop;
static volatile char *shared_page;
static void pin(int cpu) { cpu_set_t s; CPU_ZERO(&s); CPU_SET(cpu, &s); sched_setaffinity(0, sizeof s, &s); }
static void *reader(void *arg) { pin(1); while (!stop) (void)*shared_page; return NULL; }
static long ipis(void)
{
	char line[512];
	long sum = 0, a, b;
	FILE *f = fopen("/proc/interrupts", "r");
	while (fgets(line, sizeof line, f)) {
		char *q = strstr(line, "IPI");
		if (q && sscanf(strchr(line, ':') + 1, "%ld %ld", &a, &b) == 2) sum += a + b;
	}
	fclose(f);
	return sum;
}
static void t_tlb(void)
{
	char *p = isolated(PG);
	p[0] = 1;
	shared_page = p;
	pin(0);
	pthread_t th;
	pthread_create(&th, NULL, reader, NULL);
	usleep(100000);
	long i0 = ipis();
	for (int i = 0; i < 10000; i++) {
		mprotect(p, PG, PROT_READ);
		mprotect(p, PG, PROT_READ | PROT_WRITE);
		p[0] = 1;
	}
	long i1 = ipis();
	stop = 1;
	pthread_join(th, NULL);
	printf("ch12 tlb 10000 次降權（另一顆 CPU 正在讀同一頁）：IPI 增加 %ld\n", i1 - i0);
}

int main(int argc, char **argv)
{
	setvbuf(stdout, NULL, _IOLBF, 0);
	const char *t = argc > 1 ? argv[1] : "vma";
	if (!strcmp(t, "vma")) t_vma();
	else if (!strcmp(t, "fault")) t_fault();
	else if (!strcmp(t, "segv")) t_segv();
	else if (!strcmp(t, "cow")) t_cow();
	else if (!strcmp(t, "cow-cpu0")) { pin_cpu0 = 1; t_cow(); }
	else if (!strcmp(t, "swap")) t_swap();
	else if (!strcmp(t, "rmap")) t_rmap();
	else if (!strcmp(t, "tlb")) t_tlb();
	else if (!strcmp(t, "path")) t_path();
	return 0;
}
