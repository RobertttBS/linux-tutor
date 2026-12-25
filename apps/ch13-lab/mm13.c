// Ch13 實驗程式。在 VM 的 initramfs 裡跑：ext4 掛在 /mnt（/dev/vda），swap 是 /dev/vdb。
// 用法見 run.sh。輸出行以 ch13 開頭。
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <sched.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/mount.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/swap.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

#define MB (1UL << 20)
#define PG 4096UL
#define die(x) do { fprintf(stderr, "ch13 error %s: %s\n", x, strerror(errno)); exit(1); } while (0)

/* cachestat(2)：問一個檔案有幾頁在 page cache、幾頁髒、幾個 shadow。 */
struct cs_range { uint64_t off, len; };
struct cs { uint64_t cache, dirty, writeback, evicted, recently_evicted; };

static struct cs cstat(int fd)
{
	struct cs_range r = { 0, 0 };	/* len 0 = 整個檔案 */
	struct cs s;
	if (syscall(451, fd, &r, &s, 0)) die("cachestat");
	return s;
}

static void show_cs(const char *tag, const char *path)
{
	int fd = open(path, O_RDONLY);
	struct cs s = cstat(fd);
	printf("ch13 %-22s %-10s cache=%llu dirty=%llu writeback=%llu evicted=%llu recently=%llu\n",
	       tag, path, (unsigned long long)s.cache, (unsigned long long)s.dirty,
	       (unsigned long long)s.writeback, (unsigned long long)s.evicted,
	       (unsigned long long)s.recently_evicted);
	close(fd);
}

/* 讀 "key value" 或 "Key:   value kB" 格式的檔案。 */
static long long kv(const char *file, const char *key)
{
	char line[256];
	size_t n = strlen(key);
	long long v = -1;
	FILE *f = fopen(file, "r");
	if (!f) return -1;
	while (fgets(line, sizeof(line), f))
		if (!strncmp(line, key, n) && (line[n] == ' ' || line[n] == ':')) {
			v = atoll(line + n + 1);
			break;
		}
	fclose(f);
	return v;
}
#define VM(k) kv("/proc/vmstat", k)
#define MI(k) kv("/proc/meminfo", k)

static void wr(const char *file, const char *s)
{
	int fd = open(file, O_WRONLY);
	if (fd < 0 || write(fd, s, strlen(s)) < 0) die(file);
	close(fd);
}

static void drop_caches(void) { sync(); wr("/proc/sys/vm/drop_caches", "3\n"); }

/* 把整個檔案讀一次，回傳 bytes。 */
static long read_all(const char *path)
{
	static char buf[64 * 1024];
	int fd = open(path, O_RDONLY);
	long n, sum = 0;
	if (fd < 0) die(path);
	while ((n = read(fd, buf, sizeof(buf))) > 0)
		sum += n;
	close(fd);
	return sum;
}

/* 建一個 cgroup，設 memory.max 後把自己移進去。 */
static void enter_cgroup(const char *max, const char *swapmax)
{
	char pid[16];
	mkdir("/sys/fs/cgroup", 0755);
	mount("none", "/sys/fs/cgroup", "cgroup2", 0, NULL);
	wr("/sys/fs/cgroup/cgroup.subtree_control", "+memory");
	mkdir("/sys/fs/cgroup/g", 0755);
	wr("/sys/fs/cgroup/g/memory.max", max);
	if (swapmax)
		wr("/sys/fs/cgroup/g/memory.swap.max", swapmax);
	snprintf(pid, sizeof(pid), "%d", getpid());
	wr("/sys/fs/cgroup/g/cgroup.procs", pid);
}
#define CG(k) kv("/sys/fs/cgroup/g/memory.stat", k)

static void cg_counters(const char *tag)
{
	printf("ch13 %-10s pgscan_direct=%lld pgsteal_direct=%lld pgscan_kswapd=%lld file=%lldMB\n",
	       tag, CG("pgscan_direct"), CG("pgsteal_direct"), CG("pgscan_kswapd"), CG("file") >> 20);
}

/* --- cache：冷讀與熱讀 --- */
static void t_cache(void)
{
	drop_caches();
	show_cs("cold", "/mnt/mid");
	long long in0 = VM("pgpgin");
	read_all("/mnt/mid");
	long long in1 = VM("pgpgin");
	show_cs("after 1st read", "/mnt/mid");
	read_all("/mnt/mid");
	long long in2 = VM("pgpgin");
	printf("ch13 1st read: pgpgin +%lld KiB, 2nd read: pgpgin +%lld KiB\n", in1 - in0, in2 - in1);

	/* 只讀 1 個 byte，看 readahead 多讀了多少。 */
	char c;
	drop_caches();
	int fd = open("/mnt/mid", O_RDONLY);
	if (pread(fd, &c, 1, 0) != 1) die("pread");
	printf("ch13 pread 1 byte: cache=%llu pages\n", (unsigned long long)cstat(fd).cache);
	close(fd);

	drop_caches();
	fd = open("/mnt/mid", O_RDONLY);
	posix_fadvise(fd, 0, 0, POSIX_FADV_RANDOM);
	if (pread(fd, &c, 1, 0) != 1) die("pread");
	printf("ch13 pread 1 byte, FADV_RANDOM: cache=%llu pages\n", (unsigned long long)cstat(fd).cache);
	close(fd);
}

/* --- fault：mmap 檔案 --- */
static void touch_map(const char *tag, int advice)
{
	struct rusage a, b;
	size_t len = 16 * MB;
	volatile char sum = 0;
	int fd = open("/mnt/hot", O_RDONLY);
	char *p = mmap(NULL, len, PROT_READ, MAP_SHARED, fd, 0);
	if (p == MAP_FAILED) die("mmap");
	if (advice >= 0) madvise(p, len, advice);
	getrusage(RUSAGE_SELF, &a);
	for (size_t i = 0; i < len; i += PG)
		sum += p[i];
	getrusage(RUSAGE_SELF, &b);
	printf("ch13 %-24s touched=%lu pages majflt=%ld minflt=%ld\n", tag, len / PG,
	       b.ru_majflt - a.ru_majflt, b.ru_minflt - a.ru_minflt);
	munmap(p, len);
	close(fd);
}

/* 共享可寫映射：寫回之後 PTE 改回唯讀，再寫一次要再缺頁。 */
static void touch_write(void)
{
	struct rusage a, b;
	int fd = open("/mnt/j", O_RDWR);
	volatile char *p = mmap(NULL, PG, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
	if (p == MAP_FAILED) die("mmap");
	p[0] = 1;
#define STEP(tag, stmt) do { getrusage(RUSAGE_SELF, &a); stmt; getrusage(RUSAGE_SELF, &b); \
	printf("ch13 %-24s faults=%ld\n", tag, b.ru_minflt + b.ru_majflt - a.ru_minflt - a.ru_majflt); } while (0)
	STEP("write again", p[0] = 2);
	if (msync((void *)p, PG, MS_SYNC)) die("msync");
	STEP("write after msync", p[0] = 3);
	STEP("write once more", p[0] = 4);
	munmap((void *)p, PG);
	close(fd);
}

static void t_fault(void)
{
	drop_caches();
	touch_map("cold mmap", -1);
	touch_map("warm mmap", -1);
	drop_caches();
	touch_map("cold mmap MADV_RANDOM", MADV_RANDOM);
	touch_map("warm mmap MADV_RANDOM", MADV_RANDOM);
	touch_write();
}

/* --- dirty：write() 之後資料在哪 --- */
static void write_file(const char *path, size_t len)
{
	static char buf[64 * 1024];
	int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
	if (fd < 0) die(path);
	memset(buf, 'x', sizeof(buf));
	for (size_t done = 0; done < len; done += sizeof(buf))
		if (write(fd, buf, sizeof(buf)) != sizeof(buf)) die("write");
	close(fd);
}

static void t_dirty(void)
{
	printf("ch13 thresholds: background=%lld pages, dirty=%lld pages\n",
	       VM("nr_dirty_background_threshold"), VM("nr_dirty_threshold"));
	drop_caches();
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	wr("/sys/kernel/tracing/events/writeback/writeback_queue_io/enable", "1");
	wr("/sys/kernel/tracing/events/writeback/writeback_single_inode/enable", "1");
	long long out0 = VM("pgpgout");
	write_file("/mnt/w", 32 * MB);
	show_cs("just after write", "/mnt/w");
	printf("ch13 just after write: pgpgout +%lld KiB\n", VM("pgpgout") - out0);
	for (int t = 10; t <= 40; t += 10) {
		char tag[32];
		sleep(10);
		snprintf(tag, sizeof(tag), "%d s later", t);
		show_cs(tag, "/mnt/w");
	}
	printf("ch13 after 40 s: pgpgout +%lld KiB\n", VM("pgpgout") - out0);
	if (system("grep -E 'writeback_queue_io|writeback_single_inode:' /sys/kernel/tracing/trace | sed 's/^/ch13 /' | head -30")) die("grep");
	unlink("/mnt/w");
}

/* --- throttle：寫得比磁碟快的人被叫去睡 --- */
static void t_throttle(void)
{
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	wr("/proc/sys/vm/dirty_background_bytes", "4194304");
	wr("/proc/sys/vm/dirty_bytes", "8388608");
	printf("ch13 thresholds: background=%lld pages, dirty=%lld pages\n",
	       VM("nr_dirty_background_threshold"), VM("nr_dirty_threshold"));
	wr("/sys/kernel/tracing/buffer_size_kb", "8192");
	wr("/sys/kernel/tracing/events/writeback/balance_dirty_pages/enable", "1");
	write_file("/mnt/w", 128 * MB);
	wr("/sys/kernel/tracing/events/writeback/balance_dirty_pages/enable", "0");

	FILE *f = fopen("/sys/kernel/tracing/trace", "r");
	char line[512];
	int n = 0, slept = 0, printed = 0;
	long total = 0, max = 0;
	while (fgets(line, sizeof(line), f)) {
		char *q = strstr(line, " pause=");
		if (!q) continue;
		long p = atol(q + 7);
		n++;
		if (p > 0) {
			slept++;
			total += p;
			if (p > max) max = p;
			if (printed < 1 && slept > 20) {
				printf("ch13 sample: %s", strstr(line, "balance_dirty_pages:"));
				printed++;
			}
		}
	}
	fclose(f);
	printf("ch13 wrote 128 MB: balance_dirty_pages events=%d, slept=%d, total pause=%ld ms, max=%ld ms\n",
	       n, slept, total, max);
	unlink("/mnt/w");
}

/* --- reclaim：cgroup 上限 --- */
static void t_memcg(void)
{
	drop_caches();
	enter_cgroup("64M", NULL);
	cg_counters("start");
	read_all("/mnt/big");
	cg_counters("read 256M");
	printf("ch13 memory.current=%lld MB\n", kv("/sys/fs/cgroup/g/memory.stat", "file") >> 20);
	show_cs("after", "/mnt/big");
}

/* --- reclaim：整台機器不夠（用 -m 256M 開機） --- */
static void t_global(void)
{
	drop_caches();
	long long k0 = VM("pgscan_kswapd"), d0 = VM("pgscan_direct"), w0 = VM("pageoutrun");
	printf("ch13 MemTotal=%lld MB MemFree=%lld MB\n", MI("MemTotal") >> 10, MI("MemFree") >> 10);
	read_all("/mnt/big");
	printf("ch13 read 256M: pageoutrun +%lld pgscan_kswapd +%lld pgsteal_kswapd %lld pgscan_direct +%lld allocstall_movable %lld\n",
	       VM("pageoutrun") - w0, VM("pgscan_kswapd") - k0, VM("pgsteal_kswapd"),
	       VM("pgscan_direct") - d0, VM("allocstall_movable"));
	printf("ch13 MemFree=%lld MB Cached=%lld MB\n", MI("MemFree") >> 10, MI("Cached") >> 10);
}

/* --- lru：讀過幾次決定誰留下 --- */
static void read_head(const char *path, size_t len)
{
	static char buf[64 * 1024];
	int fd = open(path, O_RDONLY);
	for (size_t done = 0; done < len; done += sizeof(buf))
		if (read(fd, buf, sizeof(buf)) <= 0) die(path);
	close(fd);
}

static void lru_case(const char *tag, int times, size_t filler)
{
	drop_caches();
	for (int i = 0; i < times; i++)
		read_all("/mnt/hot");		/* 每次重新 open */
	if (filler)
		read_head("/mnt/mid", filler);	/* 先讓 inactive 比 active 大 */
	printf("ch13 [%s] before: active_file=%lld MB inactive_file=%lld MB\n",
	       tag, CG("active_file") >> 20, CG("inactive_file") >> 20);
	long long d0 = CG("pgdeactivate");
	read_all("/mnt/big");
	printf("ch13 [%s] streaming 256M: pgdeactivate +%lld\n", tag, CG("pgdeactivate") - d0);
	show_cs(tag, "/mnt/hot");
}

static void t_lru(void)
{
	enter_cgroup("64M", NULL);
	lru_case("hot read once", 1, 0);
	lru_case("hot read twice", 2, 0);
	lru_case("twice+filler", 2, 24 * MB);
}

/* --- refault：比上限大的 working set --- */
static void refault_loop(const char *tag, const char *path, size_t len)
{
	long long r0 = CG("workingset_refault_file"), a0 = CG("workingset_activate_file");
	for (int i = 1; i <= 3; i++) {
		long long in0 = VM("pgpgin");
		read_head(path, len);
		printf("ch13 [%s] loop %d over %zu MB: pgpgin +%lld MB refault +%lld activate +%lld active_file=%lld MB\n",
		       tag, i, len >> 20, (VM("pgpgin") - in0) >> 10, CG("workingset_refault_file") - r0,
		       CG("workingset_activate_file") - a0, CG("active_file") >> 20);
		r0 = CG("workingset_refault_file");
		a0 = CG("workingset_activate_file");
	}
	show_cs(tag, path);
}

static void t_refault(void)
{
	drop_caches();
	enter_cgroup("64M", NULL);
	refault_loop("80M", "/mnt/mid", 80 * MB);		/* 比整個上限大 */
	drop_caches();
	read_all("/mnt/hot");
	read_all("/mnt/hot");			/* 16 MB 進 active */
	refault_loop("56M+hot16M", "/mnt/loop", 56 * MB);	/* 塞得下 64 MB，但塞不進剩下的 48 MB */
	show_cs("56M+hot16M", "/mnt/hot");
}

/* --- journey：一個 folio 的一生（需要 mm13probe.ko） --- */
static void probe(const char *tag)
{
	/* MADV_COLD 會先 drain 本 CPU 的 folio batch，讓 LRU 旗標看得到最新狀態。 */
	static char *dummy;
	if (!dummy) {
		dummy = mmap(NULL, PG, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
		dummy[0] = 1;
	}
	madvise(dummy, PG, MADV_COLD);
	int fd = open("/mm13probe.ko", O_RDONLY);
	if (syscall(SYS_finit_module, fd, "path=/mnt/j", 0)) die("finit_module");
	close(fd);
	if (syscall(SYS_delete_module, "mm13probe", 0)) die("delete_module");
	FILE *k = fopen("/proc/sys/kernel/printk", "r");
	fclose(k);
	static int kfd = -1;
	char msg[512];
	if (kfd < 0) {
		kfd = open("/dev/kmsg", O_RDONLY | O_NONBLOCK);
		if (kfd < 0) die("kmsg");
	}
	ssize_t n;
	while ((n = read(kfd, msg, sizeof(msg) - 1)) > 0 || errno == EPIPE) {
		if (n <= 0) { errno = 0; continue; }
		msg[n] = 0;
		char *p = strstr(msg, "ch13probe ");
		if (p) printf("ch13 %-30s | %s", tag, p + 10);
	}
}

static void journey_page(int heat)
{
	char c;
	drop_caches();
	probe("0 drop_caches");
	int fd = open("/mnt/j", O_RDONLY);
	posix_fadvise(fd, 0, 0, POSIX_FADV_RANDOM);
	if (pread(fd, &c, 1, 0) != 1) die("pread");
	probe("1 first read");
	if (heat) {
		if (pread(fd, &c, 1, 0) != 1) die("pread");
		probe("2 same fd again");
		int fd2 = open("/mnt/j", O_RDONLY);
		if (pread(fd2, &c, 1, 0) != 1) die("pread");
		close(fd2);
		probe("3 another open");
	}
	close(fd);

	int w = open("/mnt/j", O_RDWR);
	volatile char *m = mmap(NULL, PG, PROT_READ, MAP_SHARED, w, 0);
	if (m == MAP_FAILED) die("mmap");
	if (heat) {
		c = m[0];
		madvise((void *)m, PG, MADV_COLD);
		probe("4 mmap + MADV_COLD");
	}
	c = m[0];
	madvise((void *)m, PG, MADV_PAGEOUT);
	probe("5 MADV_PAGEOUT");
	munmap((void *)m, PG);
	close(w);

	fd = open("/mnt/j", O_RDONLY);
	posix_fadvise(fd, 0, 0, POSIX_FADV_RANDOM);
	if (pread(fd, &c, 1, 0) != 1) die("pread");
	probe("6 read again (refault)");
	close(fd);
}

static void t_journey(void)
{
	cpu_set_t set;
	CPU_ZERO(&set);
	CPU_SET(0, &set);
	sched_setaffinity(0, sizeof(set), &set);
	if (system("cat /sys/kernel/mm/lru_gen/enabled 2>/dev/null | sed 's/^/ch13 lru_gen enabled=/'")) die("sh");
	printf("ch13 -- hot page --\n");
	journey_page(1);
	printf("ch13 -- page read once --\n");
	journey_page(0);
	if (system("[ -e /sys/kernel/debug/lru_gen ] && head -12 /sys/kernel/debug/lru_gen | sed 's/^/ch13 lru_gen: /' || true")) die("sh");
}

/* --- swap --- */
static void pagemap(const char *tag, char *p)
{
	uint64_t e;
	int fd = open("/proc/self/pagemap", O_RDONLY);
	if (pread(fd, &e, 8, (uintptr_t)p / PG * 8) != 8) die("pagemap");
	close(fd);
	if (e >> 62 & 1)
		printf("ch13 %-16s swapped: type=%llu offset=%llu\n", tag,
		       (unsigned long long)(e & 31), (unsigned long long)((e >> 5) & ((1ULL << 50) - 1)));
	else if (e >> 63)
		printf("ch13 %-16s present\n", tag);
	else
		printf("ch13 %-16s none\n", tag);
}

static void t_swap(void)
{
	size_t len = 128 * MB;
	if (system("mkswap /dev/vdb >/dev/null && swapon /dev/vdb")) die("swapon");
	enter_cgroup("64M", NULL);
	char *p = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	if (p == MAP_FAILED) die("mmap");
	madvise(p, len, MADV_NOHUGEPAGE);
	for (size_t i = 0; i < len; i += PG)
		*(size_t *)(p + i) = i + 1;
	printf("ch13 wrote 128 MB anon: anon=%lld MB swapcached=%lld MB pswpout=%lld pages\n",
	       CG("anon") >> 20, kv("/sys/fs/cgroup/g/memory.stat", "swapcached") >> 20, VM("pswpout"));
	FILE *f = fopen("/sys/fs/cgroup/g/memory.swap.current", "r");
	long long sw = 0;
	if (fscanf(f, "%lld", &sw) != 1) die("swap.current");
	fclose(f);
	printf("ch13 memory.swap.current=%lld MB SwapFree=%lld MB\n", sw >> 20, MI("SwapFree") >> 10);
	pagemap("page 0", p);
	pagemap("page 1", p + PG);
	pagemap("last page", p + len - PG);

	struct rusage a, b;
	long long in0 = VM("pswpin");
	getrusage(RUSAGE_SELF, &a);
	size_t bad = 0;
	for (size_t i = 0; i < len; i += PG)
		bad += *(size_t *)(p + i) != i + 1;
	getrusage(RUSAGE_SELF, &b);
	printf("ch13 read back: bad=%zu majflt=%ld minflt=%ld pswpin +%lld workingset_refault_anon=%lld\n",
	       bad, b.ru_majflt - a.ru_majflt, b.ru_minflt - a.ru_minflt, VM("pswpin") - in0,
	       CG("workingset_refault_anon"));
}

/* --- oom --- */
static pid_t hog(const char *name, int adj, size_t mb, int *ready)
{
	int fds[2];
	if (pipe(fds)) die("pipe");
	pid_t pid = fork();
	if (!pid) {
		char s[16], c = 0;
		snprintf(s, sizeof(s), "%d", adj);
		wr("/proc/self/oom_score_adj", s);
		syscall(SYS_prctl, 15 /* PR_SET_NAME */, name, 0, 0, 0);
		char *p = mmap(NULL, mb * MB, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
		if (p == MAP_FAILED) die("mmap");
		madvise(p, mb * MB, MADV_NOHUGEPAGE);
		for (size_t i = 0; i < mb * MB; i += PG)
			p[i] = 1;
		if (write(fds[1], &c, 1) != 1) _exit(1);
		pause();
		_exit(0);
	}
	close(fds[1]);
	char c;
	*ready = read(fds[0], &c, 1) == 1;
	close(fds[0]);
	return pid;
}

static void score(pid_t pid, const char *name)
{
	char path[64];
	int s = 0, adj = 0;
	snprintf(path, sizeof(path), "/proc/%d/oom_score", pid);
	FILE *f = fopen(path, "r");
	if (!f || fscanf(f, "%d", &s) != 1) die(path);
	fclose(f);
	snprintf(path, sizeof(path), "/proc/%d/oom_score_adj", pid);
	f = fopen(path, "r");
	if (!f || fscanf(f, "%d", &adj) != 1) die(path);
	fclose(f);
	printf("ch13 %-6s oom_score=%d oom_score_adj=%d\n", name, s, adj);
}

/* 誰呼叫了 __folio_mark_dirty：write()、mmap 寫已配置的區塊、mmap 寫 hole。 */
static void wpath_one(const char *tag, const char *path, int use_mmap)
{
	int fd = open(path, O_RDWR | O_CREAT, 0644);
	if (fd < 0 || ftruncate(fd, 4096)) die(path);
	sync();
	wr("/sys/kernel/tracing/trace", "");
	wr("/sys/kernel/tracing/tracing_on", "1");
	if (use_mmap) {
		char *p = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
		if (p == MAP_FAILED) die("mmap");
		p[0] = 1;
		munmap(p, 4096);
	} else if (write(fd, "x", 1) != 1) die("write");
	wr("/sys/kernel/tracing/tracing_on", "0");
	close(fd);
	printf("ch13 -- %s\n", tag);
	fflush(stdout);
	if (system("grep ' => ' /sys/kernel/tracing/trace | head -8 | sed 's/^/ch13 /; s/ (.*//'")) die("sh");
}

static void t_wpath(void)
{
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	wr("/sys/kernel/tracing/tracing_on", "0");
	wr("/sys/kernel/tracing/set_ftrace_filter", "__folio_mark_dirty");
	wr("/sys/kernel/tracing/current_tracer", "function");
	wr("/sys/kernel/tracing/options/func_stack_trace", "1");
	wpath_one("write()", "/mnt/w", 0);
	wpath_one("mmap, allocated block", "/mnt/j", 1);
	wpath_one("mmap, hole", "/mnt/holefile", 1);
	wr("/sys/kernel/tracing/options/func_stack_trace", "0");
}

static void t_oom(int adj)
{
	int r1, r2, r3, st;
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	wr("/sys/kernel/tracing/events/oom/mark_victim/enable", "1");
	wr("/sys/kernel/tracing/events/oom/wake_reaper/enable", "1");
	if (system("grep -E '^(MemTotal|SwapTotal)' /proc/meminfo | sed 's/^/ch13 /'")) die("sh");
	enter_cgroup("64M", "0");
	pid_t big = hog("big", 0, 30, &r1);
	pid_t small = hog("small", adj, 8, &r2);
	score(big, "big");
	score(small, "small");
	printf("ch13 now allocate 40 MB more\n");
	fflush(stdout);
	wr("/proc/sys/kernel/printk", "7");
	pid_t third = hog("third", 0, 40, &r3);
	wr("/proc/sys/kernel/printk", "1");
	printf("ch13 third finished allocating: %d\n", r3);
	pid_t p[3] = { big, small, third };
	const char *n[3] = { "big", "small", "third" };
	for (int i = 0; i < 3; i++) {
		pid_t w = waitpid(p[i], &st, WNOHANG);
		if (w == p[i])
			printf("ch13 %-6s killed by signal %d\n", n[i], WIFSIGNALED(st) ? WTERMSIG(st) : 0);
		else
			printf("ch13 %-6s alive\n", n[i]);
	}
	printf("ch13 memory.events: oom=%lld oom_kill=%lld\n",
	       kv("/sys/fs/cgroup/g/memory.events", "oom"), kv("/sys/fs/cgroup/g/memory.events", "oom_kill"));
	for (int i = 0; i < 3; i++)
		kill(p[i], SIGKILL);
	sleep(3);
	if (system("echo ch13 trace: mark_victim=$(grep -c mark_victim: /sys/kernel/tracing/trace) wake_reaper=$(grep -c wake_reaper: /sys/kernel/tracing/trace)")) die("sh");
}

/* --- 整台機器的 OOM（用 -m 256M 開機，不開 swap） --- */
static void t_goom(void)
{
	int r;
	wr("/proc/sys/kernel/printk", "7");
	pid_t p = hog("eater", 0, 400, &r);
	int st;
	waitpid(p, &st, 0);
	wr("/proc/sys/kernel/printk", "1");
	printf("ch13 eater finished=%d killed by signal %d, oom_kill=%lld\n",
	       r, WIFSIGNALED(st) ? WTERMSIG(st) : 0, VM("oom_kill"));
}

int main(int argc, char **argv)
{
	const char *m = argc > 1 ? argv[1] : "";
	setvbuf(stdout, NULL, _IOLBF, 0);
	if (!strcmp(m, "cache")) t_cache();
	else if (!strcmp(m, "fault")) t_fault();
	else if (!strcmp(m, "dirty")) t_dirty();
	else if (!strcmp(m, "throttle")) t_throttle();
	else if (!strcmp(m, "memcg")) t_memcg();
	else if (!strcmp(m, "global")) t_global();
	else if (!strcmp(m, "lru")) t_lru();
	else if (!strcmp(m, "refault")) t_refault();
	else if (!strcmp(m, "journey")) t_journey();
	else if (!strcmp(m, "swap")) t_swap();
	else if (!strcmp(m, "oom")) t_oom(0);
	else if (!strcmp(m, "oomadj")) t_oom(900);
	else if (!strcmp(m, "oomadj100")) t_oom(100);
	else if (!strcmp(m, "wpath")) t_wpath();
	else if (!strcmp(m, "goom")) t_goom();
	else { fprintf(stderr, "unknown mode %s\n", m); return 2; }
	return 0;
}
