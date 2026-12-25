/* 只追一次 open()：開 tracing、open、關 tracing。用法：onelookup <路徑> */
#include <fcntl.h>
#include <unistd.h>
#include <stdio.h>
#include <errno.h>

int main(int argc, char **argv)
{
	int on = open("/sys/kernel/tracing/tracing_on", O_WRONLY);
	int fd, err;

	if (argc < 2 || on < 0)
		return 1;
	write(on, "1", 1);
	fd = open(argv[1], O_RDONLY);
	err = errno;
	write(on, "0", 1);
	printf("ch14 open(%s) -> %s\n", argv[1], fd < 0 ? (err == ENOENT ? "ENOENT" : "error") : "ok");
	return 0;
}
