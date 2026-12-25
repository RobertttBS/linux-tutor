// 在 guest 裡看 virtio-blk：協商到的 feature、vring 中斷次數，然後用 O_DIRECT 讀 4 KiB。
#define _GNU_SOURCE
#include <err.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void features(void)
{
	char s[256] = "";
	FILE *f = fopen("/sys/bus/virtio/devices/virtio0/features", "r");
	if (!f || !fgets(s, sizeof(s), f)) err(1, "features");
	fclose(f);
	printf("ch24 features: INDIRECT_DESC(28)=%c EVENT_IDX(29)=%c VERSION_1(32)=%c ACCESS_PLATFORM(33)=%c RING_PACKED(34)=%c\n",
	       s[28], s[29], s[32], s[33], s[34]);
}

static long irqs(void)
{
	FILE *f = fopen("/proc/interrupts", "r");
	char line[512];
	long total = -1;
	while (f && fgets(line, sizeof(line), f)) {
		if (!strstr(line, "virtio0")) continue;
		char *p = strchr(line, ':') + 1, *end;
		total = 0;
		for (;;) {
			long v = strtol(p, &end, 10);
			if (end == p || (*end != ' ' && *end != '\n')) break;
			total += v; p = end;
		}
	}
	if (f) fclose(f);
	return total;
}

static int rd(int fd, void *buf, int n)
{
	for (int i = 0; i < n; i++)
		if (pread(fd, buf, 4096, (off_t)i * 4096) != 4096) err(1, "read");
	return n;
}

int main(void)
{
	void *buf;
	if (posix_memalign(&buf, 4096, 4096)) err(1, "memalign");
	int fd = open("/dev/vda", O_RDONLY | O_DIRECT);
	if (fd < 0) err(1, "/dev/vda");
	features();
	long a = irqs();
	rd(fd, buf, 100);
	printf("ch24 100 sequential 4K reads: virtio0 interrupts +%ld\n", irqs() - a);
	printf("ch24 first byte %02x\n", *(unsigned char *)buf);
	return 0;
}
