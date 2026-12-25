// Ch22 實驗：不用 liburing，直接用三個 system call 操作 io_uring。
// 用法：uring <項目>   項目：rings paths defer overflow cancel sqpoll link mshot mshot-tcp fixed aio zc disabled iopoll seccomp
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <dirent.h>
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/epoll.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <sys/wait.h>
#include <stddef.h>
#include <sys/prctl.h>
#include <linux/aio_abi.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <linux/io_uring.h>

#define DIE(x) do { perror(x); exit(1); } while (0)
#define load_acq(p)      __atomic_load_n(p, __ATOMIC_ACQUIRE)
#define store_rel(p, v)  __atomic_store_n(p, v, __ATOMIC_RELEASE)
#define FILE_PATH "/mnt/data"

struct ring {
	int fd;
	struct io_uring_params p;
	unsigned *sq_head, *sq_tail, *sq_flags, *sq_array, sq_mask;
	unsigned *cq_head, *cq_tail, *cq_overflow, cq_mask;
	struct io_uring_sqe *sqes;
	struct io_uring_cqe *cqes;
	unsigned pending;
};

static int sys_setup(unsigned n, struct io_uring_params *p) { return syscall(425, n, p); }
static int sys_register(int fd, unsigned op, void *arg, unsigned nr) { return syscall(427, fd, op, arg, nr); }
static int enter(struct ring *r, unsigned submit, unsigned min, unsigned flags)
{
	int ret = syscall(426, r->fd, submit, min, flags, NULL, 0);
	return ret < 0 ? -errno : ret;
}

static void ring_init(struct ring *r, unsigned entries, unsigned flags)
{
	memset(r, 0, sizeof(*r));
	r->p.flags = flags;
	r->p.sq_thread_idle = 100;	/* ms，只有 SQPOLL 用 */
	r->fd = sys_setup(entries, &r->p);
	if (r->fd < 0) DIE("io_uring_setup");

	size_t sqsz = r->p.sq_off.array + r->p.sq_entries * sizeof(unsigned);
	size_t cqsz = r->p.cq_off.cqes + r->p.cq_entries * sizeof(struct io_uring_cqe);
	size_t sz = sqsz > cqsz ? sqsz : cqsz;	/* IORING_FEAT_SINGLE_MMAP */
	char *q = mmap(NULL, sz, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_POPULATE, r->fd, IORING_OFF_SQ_RING);
	r->sqes = mmap(NULL, r->p.sq_entries * sizeof(struct io_uring_sqe), PROT_READ | PROT_WRITE,
		       MAP_SHARED | MAP_POPULATE, r->fd, IORING_OFF_SQES);
	if (q == MAP_FAILED || r->sqes == MAP_FAILED) DIE("mmap");
	r->sq_head = (void *)(q + r->p.sq_off.head);
	r->sq_tail = (void *)(q + r->p.sq_off.tail);
	r->sq_flags = (void *)(q + r->p.sq_off.flags);
	r->sq_array = (void *)(q + r->p.sq_off.array);
	r->sq_mask = *(unsigned *)(q + r->p.sq_off.ring_mask);
	r->cq_head = (void *)(q + r->p.cq_off.head);
	r->cq_tail = (void *)(q + r->p.cq_off.tail);
	r->cq_overflow = (void *)(q + r->p.cq_off.overflow);
	r->cq_mask = *(unsigned *)(q + r->p.cq_off.ring_mask);
	r->cqes = (void *)(q + r->p.cq_off.cqes);
}

/* 填一個 SQE。tail 先不公開，publish() 才公開。 */
static struct io_uring_sqe *get_sqe(struct ring *r, int op, int fd, void *addr, unsigned len, __u64 off, __u64 ud)
{
	unsigned idx = (*r->sq_tail + r->pending) & r->sq_mask;
	struct io_uring_sqe *s = &r->sqes[idx];
	memset(s, 0, sizeof(*s));
	s->opcode = op; s->fd = fd; s->addr = (unsigned long)addr; s->len = len; s->off = off; s->user_data = ud;
	r->sq_array[idx] = idx;
	r->pending++;
	return s;
}

static unsigned publish(struct ring *r)
{
	unsigned n = r->pending;
	store_rel(r->sq_tail, *r->sq_tail + n);	/* SQE 內容要先於 tail 被看到 */
	r->pending = 0;
	return n;
}

static int submit(struct ring *r, unsigned min, unsigned flags)
{
	unsigned n = publish(r);
	return enter(r, n, min, flags | (min ? IORING_ENTER_GETEVENTS : 0));
}

static unsigned cq_ready(struct ring *r) { return load_acq(r->cq_tail) - *r->cq_head; }

static int reap(struct ring *r, struct io_uring_cqe *out)
{
	if (!cq_ready(r)) return 0;
	*out = r->cqes[*r->cq_head & r->cq_mask];
	store_rel(r->cq_head, *r->cq_head + 1);	/* 讀完 CQE 才能把格子還給核心 */
	return 1;
}

static void wait_print(struct ring *r, const char *tag, unsigned n)
{
	struct io_uring_cqe c;
	for (unsigned i = 0; i < n; i++) {
		while (!reap(r, &c)) {
			int ret = enter(r, 0, 1, IORING_ENTER_GETEVENTS);
			if (ret < 0 && ret != -EINTR) { printf("%s: enter=%d\n", tag, ret); return; }
		}
		printf("%s: user_data=%llu res=%d flags=0x%x\n", tag, (unsigned long long)c.user_data, c.res, c.flags);
	}
}

/* ---- tracefs：只看 io_uring 的事件 ---- */
#define TR "/sys/kernel/tracing/"
static void wr(const char *path, const char *s)
{
	int fd = open(path, O_WRONLY | O_TRUNC);
	if (fd < 0 || write(fd, s, strlen(s)) < 0) perror(path);
	if (fd >= 0) close(fd);
}
static void trace_start(void) { wr(TR "trace", ""); wr(TR "events/io_uring/enable", "1"); }
static void trace_stop(void)
{
	wr(TR "events/io_uring/enable", "0");
	FILE *f = fopen(TR "trace", "r");
	char line[512];
	while (f && fgets(line, sizeof(line), f)) {
		char *e = strstr(line, ": io_uring_");
		if (!e) continue;
		/* 只印「哪個 task：哪個事件」，參數太長就截掉 */
		char task[32] = {0};
		sscanf(line, " %31s", task);
		char *ev = e + 2, *colon = strchr(ev, ':');
		printf("  trace %-18s %.*s\n", task, (int)(colon - ev), ev);
	}
	if (f) fclose(f);
}

static void drop_cache(void) { sync(); wr("/proc/sys/vm/drop_caches", "3"); }

static void list_threads(void)
{
	DIR *d = opendir("/proc/self/task");
	struct dirent *e;
	printf("threads:");
	while ((e = readdir(d))) {
		char p[300], comm[32] = {0};
		if (e->d_name[0] == '.') continue;
		snprintf(p, sizeof(p), "/proc/self/task/%s/comm", e->d_name);
		FILE *f = fopen(p, "r");
		if (f && fgets(comm, sizeof(comm), f)) { comm[strcspn(comm, "\n")] = 0; printf(" %s", comm); }
		if (f) fclose(f);
	}
	printf("\n");
	closedir(d);
}

/* /proc/self/fdinfo/<ring fd>：只印佇列計數、PollList 和 overflow 的頭兩筆 */
static void fdinfo(int fd)
{
	char p[64], line[256];
	int ov = -1;
	snprintf(p, sizeof(p), "/proc/self/fdinfo/%d", fd);
	FILE *f = fopen(p, "r");
	while (f && fgets(line, sizeof(line), f)) {
		if (!strncmp(line, "CqOverflowList", 14)) ov = 0;
		else if (ov >= 0 && ++ov > 2) continue;
		if (ov >= 0 || !strncmp(line, "SqTail", 6) || !strncmp(line, "CqTail", 6) ||
		    !strncmp(line, "PollList", 8) || !strncmp(line, "  op=", 5))
			printf("  fdinfo %s", line);
	}
	if (f) fclose(f);
}

static char buf[8192] __attribute__((aligned(4096)));

/* 先做一次直接 I/O 用掉磁碟的額度，下一個 I/O 就得等限速。 */
static void use_disk_budget(void)
{
	static char tmp[4096] __attribute__((aligned(4096)));
	int fd = open(FILE_PATH, O_RDONLY | O_DIRECT);
	if (fd < 0 || pread(fd, tmp, 4096, 512 * 1024) != 4096) DIE("O_DIRECT");
	close(fd);
}

static void do_cancel(void)
{
	struct ring r;
	int pfd[2];
	if (pipe(pfd)) DIE("pipe");
	ring_init(&r, 8, 0);
	get_sqe(&r, IORING_OP_READ, pfd[0], buf, 64, -1, 1);
	submit(&r, 0, 0);
	fdinfo(r.fd);
	get_sqe(&r, IORING_OP_ASYNC_CANCEL, -1, (void *)1UL /* 要取消的 user_data */, 0, 0, 2);
	submit(&r, 2, 0);
	wait_print(&r, "cancel", 2);
	get_sqe(&r, IORING_OP_ASYNC_CANCEL, -1, (void *)99UL, 0, 0, 3);
	submit(&r, 1, 0);
	wait_print(&r, "不存在的", 1);

	/* 正在等磁碟的 buffered 讀取：取消找不到它 */
	int fd = open(FILE_PATH, O_RDONLY);
	if (fd < 0) DIE(FILE_PATH);
	drop_cache();
	use_disk_budget();
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 4);
	submit(&r, 0, 0);
	get_sqe(&r, IORING_OP_ASYNC_CANCEL, -1, (void *)4UL, 0, 0, 5);
	submit(&r, 2, 0);
	wait_print(&r, "等磁碟中", 2);
}

/* ---- 項目 ---- */
static void do_rings(void)
{
	struct ring r;
	ring_init(&r, 8, 0);
	printf("sq_entries=%u cq_entries=%u features=0x%x\n", r.p.sq_entries, r.p.cq_entries, r.p.features);
	printf("off: sq.head=%u sq.tail=%u cq.head=%u cq.tail=%u sq_flags=%u cq_overflow=%u cqes=%u array=%u\n",
	       r.p.sq_off.head, r.p.sq_off.tail, r.p.cq_off.head, r.p.cq_off.tail,
	       r.p.sq_off.flags, r.p.cq_off.overflow, r.p.cq_off.cqes, r.p.sq_off.array);
	FILE *f = fopen("/proc/self/maps", "r");
	char line[256];
	while (f && fgets(line, sizeof(line), f))
		if (strstr(line, "io_uring")) printf("maps: %s", line);
	fclose(f);
	for (int i = 0; i < 8; i++) get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 100 + i);
	printf("before enter: sq.head=%u sq.tail=%u cq.tail=%u\n", *r.sq_head, *r.sq_tail, *r.cq_tail);
	publish(&r);
	printf("after store tail: sq.head=%u sq.tail=%u cq.tail=%u\n", *r.sq_head, *r.sq_tail, *r.cq_tail);
	int ret = enter(&r, 8, 0, 0);
	printf("enter(to_submit=8, min_complete=0)=%d -> sq.head=%u cq.tail=%u\n", ret, load_acq(r.sq_head), load_acq(r.cq_tail));
}

static void do_paths(void)
{
	struct ring r;
	int fd = open(FILE_PATH, O_RDONLY), pfd[2], ret;
	if (fd < 0) DIE(FILE_PATH);
	ring_init(&r, 8, 0);

	puts("== A 命中 page cache");
	if (pread(fd, buf, 4096, 0) != 4096) DIE("pread");
	trace_start();
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 1);
	ret = submit(&r, 0, 0);
	printf("enter=%d，回來時 CQ 裡已有 %u 筆\n", ret, cq_ready(&r));
	wait_print(&r, "A", 1);
	trace_stop();

	puts("== B 沒命中 page cache");
	drop_cache();
	use_disk_budget();
	trace_start();
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 2);
	ret = submit(&r, 0, 0);
	printf("enter=%d，回來時 CQ 裡有 %u 筆\n", ret, cq_ready(&r));
	wait_print(&r, "B", 1);
	trace_stop();
	list_threads();

	puts("== C 空的 pipe（可以 poll）");
	if (pipe(pfd)) DIE("pipe");
	trace_start();
	get_sqe(&r, IORING_OP_READ, pfd[0], buf, 64, -1, 3);
	ret = submit(&r, 0, 0);
	printf("enter=%d，回來時 CQ 裡有 %u 筆\n", ret, cq_ready(&r));
	list_threads();
	if (write(pfd[1], "hello", 5) != 5) DIE("write");
	wait_print(&r, "C", 1);
	trace_stop();

	puts("== D fsync（prep 時就要求走 io-wq）");
	trace_start();
	get_sqe(&r, IORING_OP_FSYNC, fd, NULL, 0, 0, 4);
	submit(&r, 1, 0);
	wait_print(&r, "D", 1);
	trace_stop();
	list_threads();

	puts("== E 命中 page cache，但加 IOSQE_ASYNC");
	if (pread(fd, buf, 4096, 0) != 4096) DIE("pread");
	trace_start();
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 5)->flags = IOSQE_ASYNC;
	submit(&r, 1, 0);
	wait_print(&r, "E", 1);
	trace_stop();

	puts("== F ext4 的 buffered 寫入");
	int wfd = open(FILE_PATH, O_WRONLY);
	if (wfd < 0) DIE("open w");
	trace_start();
	get_sqe(&r, IORING_OP_WRITE, wfd, buf, 4096, 0, 6);
	submit(&r, 1, 0);
	wait_print(&r, "F", 1);
	trace_stop();
}

static void do_defer(void)
{
	static const struct { const char *name; unsigned flags; } m[] = {
		{ "預設", 0 },
		{ "DEFER_TASKRUN", IORING_SETUP_SINGLE_ISSUER | IORING_SETUP_DEFER_TASKRUN },
	};
	for (int i = 0; i < 2; i++) {
		struct ring r;
		int pfd[2];
		if (pipe(pfd)) DIE("pipe");
		ring_init(&r, 8, m[i].flags);
		get_sqe(&r, IORING_OP_READ, pfd[0], buf, 64, -1, 1);
		submit(&r, 0, 0);
		trace_start();
		if (write(pfd[1], "x", 1) != 1) DIE("write");
		printf("%s: write() 回來後、不呼叫 enter，CQ 裡有 %u 筆\n", m[i].name, cq_ready(&r));
		enter(&r, 0, 0, IORING_ENTER_GETEVENTS);
		printf("%s: enter(0,0,GETEVENTS) 之後有 %u 筆\n", m[i].name, cq_ready(&r));
		trace_stop();
		close(r.fd); close(pfd[0]); close(pfd[1]);
	}
}

static void do_overflow(void)
{
	struct ring r;
	struct io_uring_cqe c;
	unsigned long long sum = 0;
	int got = 0;
	ring_init(&r, 4, 0);
	printf("sq_entries=%u cq_entries=%u NODROP=%d\n", r.p.sq_entries, r.p.cq_entries, !!(r.p.features & IORING_FEAT_NODROP));
	for (int b = 0; b < 5; b++) {
		for (int i = 0; i < 4; i++) get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, b * 4 + i + 1);
		submit(&r, 0, 0);
	}
	printf("交了 20 個、一個都沒收：CQ 裡 %u 筆，CQ_OVERFLOW 旗標=%d，cq_overflow=%u\n",
	       cq_ready(&r), !!(load_acq(r.sq_flags) & IORING_SQ_CQ_OVERFLOW), *r.cq_overflow);
	fdinfo(r.fd);
	while (got < 20) {
		while (reap(&r, &c)) { got++; sum = sum * 31 + c.user_data; if (c.user_data != (unsigned)got) printf("順序錯 %llu\n", (unsigned long long)c.user_data); }
		if (got < 20) enter(&r, 0, 0, IORING_ENTER_GETEVENTS);
	}
	printf("最後收到 %d 筆，順序 1..20，CQ_OVERFLOW 旗標=%d，cq_overflow=%u\n",
	       got, !!(load_acq(r.sq_flags) & IORING_SQ_CQ_OVERFLOW), *r.cq_overflow);
}

static void do_sqpoll(void)
{
	struct ring r;
	ring_init(&r, 8, IORING_SETUP_SQPOLL);
	list_threads();

	get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 1);
	publish(&r);
	__atomic_thread_fence(__ATOMIC_SEQ_CST);
	if (load_acq(r.sq_flags) & IORING_SQ_NEED_WAKEUP) enter(&r, 0, 0, IORING_ENTER_SQ_WAKEUP);
	while (!cq_ready(&r)) ;
	printf("thread 醒著時：只寫 tail，CQE 就出現了\n");
	struct io_uring_cqe c; reap(&r, &c);

	usleep(500 * 1000);	/* sq_thread_idle 是 100 ms */
	printf("閒置 500 ms 後 NEED_WAKEUP=%d\n", !!(load_acq(r.sq_flags) & IORING_SQ_NEED_WAKEUP));
	get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 2);
	publish(&r);
	usleep(200 * 1000);
	printf("只寫 tail、不叫醒，200 ms 後 CQ 裡有 %u 筆\n", cq_ready(&r));
	enter(&r, 0, 0, IORING_ENTER_SQ_WAKEUP);
	while (!cq_ready(&r)) ;
	printf("enter(IORING_ENTER_SQ_WAKEUP) 之後有 %u 筆\n", cq_ready(&r));
}

static void do_link(void)
{
	struct ring r;
	int fd = open(FILE_PATH, O_RDONLY), sfd = open("/mnt/short", O_RDONLY);
	ring_init(&r, 8, 0);

	puts("== 讀滿：下一個照常執行");
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 1)->flags = IOSQE_IO_LINK;
	get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 2);
	submit(&r, 2, 0); wait_print(&r, "full", 2);

	puts("== 短讀（檔案只有 10 byte）：IO_LINK");
	get_sqe(&r, IORING_OP_READ, sfd, buf, 4096, 0, 1)->flags = IOSQE_IO_LINK;
	get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 2)->flags = IOSQE_IO_LINK;
	get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 3);
	submit(&r, 3, 0); wait_print(&r, "soft", 3);

	puts("== 短讀：IO_HARDLINK");
	get_sqe(&r, IORING_OP_READ, sfd, buf, 4096, 0, 1)->flags = IOSQE_IO_HARDLINK;
	get_sqe(&r, IORING_OP_NOP, -1, NULL, 0, 0, 2);
	submit(&r, 2, 0); wait_print(&r, "hard", 2);
}

static void do_mshot(void)
{
	struct ring r;
	int sv[2], n = 4;
	static char bufs[4][64];
	ring_init(&r, 8, 0);
	struct io_uring_buf_ring *br = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	struct io_uring_buf_reg reg = { .ring_addr = (unsigned long)br, .ring_entries = n, .bgid = 7 };
	if (sys_register(r.fd, IORING_REGISTER_PBUF_RING, &reg, 1) < 0) DIE("pbuf");
	for (int i = 0; i < n; i++)
		br->bufs[i] = (struct io_uring_buf){ .addr = (unsigned long)bufs[i], .len = 64, .bid = i, .resv = br->bufs[i].resv };
	store_rel(&br->tail, n);

	if (socketpair(AF_UNIX, SOCK_DGRAM, 0, sv)) DIE("socketpair");
	struct io_uring_sqe *s = get_sqe(&r, IORING_OP_RECV, sv[0], NULL, 0, 0, 9);
	s->ioprio = IORING_RECV_MULTISHOT;
	s->flags = IOSQE_BUFFER_SELECT;
	s->buf_group = 7;
	trace_start();
	printf("enter=%d（1 個 SQE）\n", submit(&r, 0, 0));
	for (int i = 0; i < 5; i++) {
		char m[8];
		int len = sprintf(m, "msg%d", i);
		if (send(sv[1], m, len, 0) != len) DIE("send");
		enter(&r, 0, 0, IORING_ENTER_GETEVENTS);
		struct io_uring_cqe c;
		while (reap(&r, &c))
			printf("第 %d 次 send 之後收到：res=%d flags=0x%x MORE=%d buf=%d\n", i + 1, c.res, c.flags,
			       !!(c.flags & IORING_CQE_F_MORE),
			       c.flags & IORING_CQE_F_BUFFER ? (int)(c.flags >> IORING_CQE_BUFFER_SHIFT) : -1);
	}
	trace_stop();
}

static void do_fixed(void)
{
	struct ring r;
	int fd = open(FILE_PATH, O_RDONLY);
	ring_init(&r, 8, 0);
	struct iovec iov = { buf, sizeof(buf) };
	if (sys_register(r.fd, IORING_REGISTER_FILES, &fd, 1) < 0) DIE("files");
	if (sys_register(r.fd, IORING_REGISTER_BUFFERS, &iov, 1) < 0) DIE("buffers");
	close(fd);
	printf("已 close(fd=%d)\n", fd);
	struct io_uring_sqe *s = get_sqe(&r, IORING_OP_READ_FIXED, 0, buf, 4096, 0, 1);
	s->flags = IOSQE_FIXED_FILE; s->buf_index = 0;
	submit(&r, 1, 0); wait_print(&r, "fixed file + fixed buf", 1);
	get_sqe(&r, IORING_OP_READ_FIXED, 0, buf + 8192 - 100, 4096, 0, 2)->flags = IOSQE_FIXED_FILE;
	submit(&r, 1, 0); wait_print(&r, "超出註冊範圍", 1);
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 3);
	submit(&r, 1, 0); wait_print(&r, "一般 fd（已關）", 1);
}

static void do_aio(void)
{
	aio_context_t ctx = 0;
	int fd = open(FILE_PATH, O_RDONLY);
	if (syscall(SYS_io_setup, 8, &ctx) < 0) DIE("io_setup");
	drop_cache();
	struct iocb cb = { .aio_lio_opcode = IOCB_CMD_PREAD, .aio_fildes = fd, .aio_buf = (unsigned long)buf, .aio_nbytes = 4096 };
	struct iocb *cbs[] = { &cb };
	struct io_event ev;
	struct timespec zero = { 0 };
	long n = syscall(SYS_io_submit, ctx, 1, cbs);
	long got = syscall(SYS_io_getevents, ctx, 0, 1, &ev, &zero);
	printf("buffered + 冷 cache：io_submit=%ld，回來時就有 %ld 個事件，res=%lld\n", n, got, (long long)ev.res);
	int ep = epoll_create1(0);
	struct epoll_event e = { .events = EPOLLIN };
	int ret = epoll_ctl(ep, EPOLL_CTL_ADD, fd, &e);
	printf("epoll_ctl(一般檔案)=%d errno=%s\n", ret, ret ? strerror(errno) : "-");
	struct pollfd p = { .fd = fd, .events = POLLIN };
	drop_cache();
	printf("poll(冷 cache 的檔案)=%d revents=0x%x\n", poll(&p, 1, 0), p.revents);
}

static void do_zc(void)
{
	struct ring r;
	int ls = socket(AF_INET, SOCK_STREAM, 0), cs = socket(AF_INET, SOCK_STREAM, 0);
	struct sockaddr_in a = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
	socklen_t al = sizeof(a);
	if (bind(ls, (void *)&a, al) || listen(ls, 1) || getsockname(ls, (void *)&a, &al) || connect(cs, (void *)&a, al)) DIE("tcp");
	int ss = accept(ls, NULL, NULL);
	ring_init(&r, 8, 0);
	struct io_uring_sqe *s = get_sqe(&r, IORING_OP_SEND_ZC, cs, buf, 4096, 0, 1);
	s->ioprio = IORING_SEND_ZC_REPORT_USAGE;
	submit(&r, 1, 0);
	wait_print(&r, "send_zc", 1);
	static char rx[4096];
	if (recv(ss, rx, sizeof(rx), MSG_WAITALL) != 4096) DIE("recv");
	wait_print(&r, "send_zc", 1);
}

static void try_setup(const char *who)
{
	struct io_uring_params p = { 0 };
	int fd = sys_setup(4, &p);
	printf("  %-10s io_uring_setup -> %s\n", who, fd < 0 ? strerror(errno) : "OK");
	if (fd >= 0) close(fd);
}

static void do_disabled(void)
{
	struct ring old;
	ring_init(&old, 4, 0);
	const char *vals[] = { "0", "1", "2" };
	for (int i = 0; i < 3; i++) {
		wr("/proc/sys/kernel/io_uring_disabled", vals[i]);
		printf("io_uring_disabled=%s\n", vals[i]);
		try_setup("root");
		fflush(stdout);
		pid_t pid = fork();
		if (!pid) { if (setgid(1000) || setuid(1000)) DIE("setuid"); try_setup("uid 1000"); fflush(stdout); _exit(0); }
		waitpid(pid, NULL, 0);
	}
	get_sqe(&old, IORING_OP_NOP, -1, NULL, 0, 0, 1);
	printf("值為 2 時，先前建好的 ring：enter=%d\n", submit(&old, 1, 0));
	wr("/proc/sys/kernel/io_uring_disabled", "0");
}

/* 用 seccomp 讓 openat() 一律回 EPERM，再看 io_uring 開不開得了檔。 */
static void open_both_ways(const char *tag)
{
	struct ring r;
	struct io_uring_cqe c = { 0 };
	int fd = syscall(SYS_openat, AT_FDCWD, FILE_PATH, O_RDONLY);
	printf("%s: openat() -> %s\n", tag, fd < 0 ? strerror(errno) : "OK");
	ring_init(&r, 4, 0);
	get_sqe(&r, IORING_OP_OPENAT, AT_FDCWD, FILE_PATH, 0, 0, 1);
	submit(&r, 1, 0);
	reap(&r, &c);
	printf("%s: IORING_OP_OPENAT -> res=%d（%s）\n", tag, c.res, c.res < 0 ? strerror(-c.res) : "拿到 fd");
	close(r.fd);
}

static void do_seccomp(void)
{
	struct sock_filter f[] = {
		BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
		BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_openat, 0, 1),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
	};
	struct sock_fprog prog = { .len = 4, .filter = f };
	if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &prog)) DIE("seccomp");
	open_both_ways("只有 seccomp");

	/* 再加 io_uring 自己的限制：這個 task 建的 ring 只能用 NOP */
	static struct { struct io_uring_task_restriction h; struct io_uring_restriction r[1]; } res;
	res.h.nr_res = 1;
	res.r[0].opcode = IORING_RESTRICTION_SQE_OP;
	res.r[0].sqe_op = IORING_OP_NOP;
	if (sys_register(-1, IORING_REGISTER_RESTRICTIONS, &res, 1) < 0) DIE("restrictions");
	open_both_ways("加上 io_uring 限制");
}

/* TCP multishot recv，只給 2 個緩衝區。看緩衝區用完的錯誤什麼時候出現 */
static void show_cqes(struct ring *r, const char *when)
{
	struct io_uring_cqe c;
	int n = 0;
	usleep(200000);
	enter(r, 0, 0, IORING_ENTER_GETEVENTS);
	for (; reap(r, &c); n++)
		printf("%s：res=%d MORE=%d buf=%d\n", when, c.res, !!(c.flags & IORING_CQE_F_MORE),
		       c.flags & IORING_CQE_F_BUFFER ? (int)(c.flags >> IORING_CQE_BUFFER_SHIFT) : -1);
	if (!n) printf("%s：沒有 CQE\n", when);
}

static void do_mshot_tcp(void)
{
	struct ring r;
	static char bufs[2][64];
	struct sockaddr_in a = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
	socklen_t al = sizeof(a);
	int l = socket(AF_INET, SOCK_STREAM, 0), c = socket(AF_INET, SOCK_STREAM, 0), s;

	if (bind(l, (void *)&a, al) || listen(l, 1) || getsockname(l, (void *)&a, &al) ||
	    connect(c, (void *)&a, al) || (s = accept(l, NULL, NULL)) < 0) DIE("tcp");
	ring_init(&r, 8, 0);
	struct io_uring_buf_ring *br = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	struct io_uring_buf_reg reg = { .ring_addr = (unsigned long)br, .ring_entries = 2, .bgid = 7 };
	if (sys_register(r.fd, IORING_REGISTER_PBUF_RING, &reg, 1) < 0) DIE("pbuf");
	for (int i = 0; i < 2; i++)
		br->bufs[i] = (struct io_uring_buf){ .addr = (unsigned long)bufs[i], .len = 64, .bid = i, .resv = br->bufs[i].resv };
	store_rel(&br->tail, 2);
	struct io_uring_sqe *q = get_sqe(&r, IORING_OP_RECV, s, NULL, 0, 0, 9);
	q->ioprio = IORING_RECV_MULTISHOT;
	q->flags = IOSQE_BUFFER_SELECT;
	q->buf_group = 7;
	printf("enter=%d（1 個 SQE，2 個緩衝區）\n", submit(&r, 0, 0));
	for (int i = 1; i <= 3; i++) {
		char w[40];
		if (send(c, "hello", 5, 0) != 5) DIE("send");
		sprintf(w, "第 %d 次 send 之後", i);
		show_cqes(&r, w);
		if (i == 2) { sleep(1); show_cqes(&r, "停 1 秒"); }
	}
}

static void do_iopoll(void)
{
	struct ring r;
	int fd = open(FILE_PATH, O_RDONLY | O_DIRECT);
	if (fd < 0) DIE("O_DIRECT");
	ring_init(&r, 8, IORING_SETUP_IOPOLL);
	get_sqe(&r, IORING_OP_READ, fd, buf, 4096, 0, 1);
	printf("enter=%d\n", submit(&r, 1, 0));
	wait_print(&r, "iopoll", 1);
}

int main(int argc, char **argv)
{
	static const struct { const char *n; void (*f)(void); } t[] = {
		{ "rings", do_rings }, { "paths", do_paths }, { "defer", do_defer }, { "overflow", do_overflow }, { "cancel", do_cancel },
		{ "sqpoll", do_sqpoll }, { "link", do_link }, { "mshot", do_mshot }, { "mshot-tcp", do_mshot_tcp }, { "fixed", do_fixed },
		{ "aio", do_aio }, { "zc", do_zc }, { "disabled", do_disabled }, { "iopoll", do_iopoll }, { "seccomp", do_seccomp },
	};
	setvbuf(stdout, NULL, _IOLBF, 0);
	for (unsigned i = 0; i < sizeof(t) / sizeof(t[0]); i++)
		if (argc > 1 && !strcmp(argv[1], t[i].n)) { t[i].f(); return 0; }
	fprintf(stderr, "用法：uring <項目>\n");
	return 1;
}
