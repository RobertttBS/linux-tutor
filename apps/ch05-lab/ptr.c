/* 同一個壞指標，交給不同的檔案，結果不同：只有真的去讀它的 kernel 程式才會回 EFAULT。 */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

static void try(const char *what, int fd, const void *buf, size_t n)
{
	errno = 0;
	long r = write(fd, buf, n);
	printf("ptr %-34s -> %ld %s\n", what, r, r < 0 ? strerror(errno) : "");
}

int main(void)
{
	int p[2], null = open("/dev/null", O_WRONLY);
	long pg = sysconf(_SC_PAGESIZE);
	char *two = mmap(NULL, 2 * pg, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);

	if (pipe(p) || null < 0 || two == MAP_FAILED || munmap(two + pg, pg))
		return 1;
	memset(two, 'a', pg);

	try("/dev/null, addr 0x10", null, (void *)0x10, 100);
	try("pipe, addr 0x10", p[1], (void *)0x10, 100);
	try("pipe, kernel addr", p[1], (void *)0xffff800080010000UL, 100);
	try("/dev/null, kernel addr", null, (void *)0xffff800080010000UL, 100);
	try("pipe, 10 bytes before a hole", p[1], two + pg - 10, 100);
	try("pipe, good buffer", p[1], two, 100);
	return 0;
}
