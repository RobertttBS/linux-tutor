/* 用 /proc/<pid>/pagemap 看 fork 前後，父子的同一個虛擬位址指到哪個實體頁。 */
#define _GNU_SOURCE
#include <fcntl.h>
#include <linux/io_uring.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <sys/wait.h>
#include <unistd.h>

#define N 256			/* 頁數，4 KiB 一頁 = 1 MiB */

static uint64_t pfn(const void *addr)	/* 0 = page table 裡沒有 */
{
	uint64_t e = 0;
	int fd = open("/proc/self/pagemap", O_RDONLY);

	if (pread(fd, &e, 8, (uintptr_t)addr / 4096 * 8) != 8)
		exit(1);
	close(fd);
	return e >> 63 ? e & ((1ULL << 55) - 1) : 0;
}

static int present(const char *m)
{
	int i, n = 0;

	for (i = 0; i < N; i++)
		n += pfn(m + i * 4096) != 0;
	return n;
}

static long minflt(void)
{
	struct rusage u;

	getrusage(RUSAGE_SELF, &u);
	return u.ru_minflt;
}

/* 把一頁註冊成 io_uring 固定緩衝區 (kernel 用 pin_user_pages 釘住它)，再 fork。 */
static void pinned(void)
{
	struct io_uring_params params = { 0 };
	struct iovec iov;
	uint64_t before;
	char *buf;
	int ring;

	buf = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	madvise(buf, 4096, MADV_NOHUGEPAGE);
	buf[0] = 'P';
	ring = syscall(SYS_io_uring_setup, 4, &params);
	iov.iov_base = buf;
	iov.iov_len = 4096;
	if (ring < 0 || syscall(SYS_io_uring_register, ring, IORING_REGISTER_BUFFERS, &iov, 1)) {
		perror("io_uring");
		return;
	}
	before = pfn(buf);
	if (!fork()) {
		printf("ch04 pinned page: child same frame as parent: %d, child reads '%c'\n", pfn(buf) == before, buf[0]);
		_exit(0);
	}
	wait(NULL);
	printf("ch04 pinned page: parent frame unchanged: %d\n", pfn(buf) == before);
	close(ring);
}

int main(int argc, char **argv)
{
	int writes = argc > 1 ? atoi(argv[1]) : 10;
	int dirty_file = argc > 2 ? atoi(argv[2]) : 0;	/* 1: fork 前寫一頁 private 檔案映射 */
	int up[2], down[2], i, fd;
	volatile char sum = 0;
	char *anon, *file, c;
	uint64_t before, after;
	long f0;
	pid_t pid;

	setvbuf(stdout, NULL, _IONBF, 0);
	fd = open("/tmpfile", O_RDWR | O_CREAT, 0600);
	if (fd < 0 || ftruncate(fd, N * 4096))
		return 1;
	anon = mmap(NULL, N * 4096, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	madvise(anon, N * 4096, MADV_NOHUGEPAGE);	/* 不要讓 THP 把 256 頁併成大頁 */
	file = mmap(NULL, N * 4096, PROT_READ | PROT_WRITE, MAP_PRIVATE, fd, 0);
	for (i = 0; i < N; i++) {
		anon[i * 4096] = 'A';
		sum += file[i * 4096];
	}
	if (dirty_file)
		file[0] = 'F';
	printf("ch04 parent before fork: anon present=%d file present=%d\n", present(anon), present(file));
	before = pfn(anon);
	if (pipe(up) || pipe(down))
		return 1;

	pid = fork();
	if (!pid) {
		int a = present(anon), fi = present(file);

		printf("ch04 child  after fork:  anon present=%d file present=%d\n", a, fi);
		printf("ch04 child  page0 same frame as parent: %d\n", pfn(anon) == before);
		f0 = minflt();
		f0 = minflt();	/* 第一次呼叫可能自己就 fault 一次，量第二次起 */
		for (i = 0; i < writes; i++)
			anon[i * 4096] = 'B';
		printf("ch04 child  wrote %d pages: minor faults=%ld\n", writes, minflt() - f0);
		printf("ch04 child  page0 same frame as parent: %d, reads '%c'\n", pfn(anon) == before, anon[0]);
		if (write(up[1], "x", 1) != 1 || read(down[0], &c, 1) != 1)
			_exit(1);
		_exit(0);
	}
	if (read(up[0], &c, 1) != 1)
		return 1;
	printf("ch04 parent page0 frame unchanged: %d, reads '%c'\n", pfn(anon) == before, anon[0]);
	if (write(down[1], "x", 1) != 1)
		return 1;
	waitpid(pid, NULL, 0);

	/* 子行程走了以後，父行程寫一個仍然唯讀、但只剩自己在用的頁 */
	after = pfn(anon + (N - 1) * 4096);
	f0 = minflt();
	f0 = minflt();
	anon[(N - 1) * 4096] = 'C';
	f0 = minflt() - f0;
	printf("ch04 parent writes after child exit: minor faults=%ld, same frame=%d\n",
	       f0, pfn(anon + (N - 1) * 4096) == after);
	unlink("/tmpfile");
	pinned();
	return 0;
}
