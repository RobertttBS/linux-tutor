// 最小版 ethtool：nettool gro <dev> on|off ；nettool stats <dev> <子字串> ；nettool rxhash <dev> -
#include <linux/ethtool.h>
#include <linux/sockios.h>
#include <net/if.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>

static int fd;
static struct ifreq ifr;

static void do_ioctl(void *p)
{
	ifr.ifr_data = p;
	if (ioctl(fd, SIOCETHTOOL, &ifr) < 0) {
		perror("SIOCETHTOOL");
		exit(1);
	}
}

int main(int argc, char **argv)
{
	if (argc < 4) {
		fprintf(stderr, "用法: nettool gro|stats|rxhash <dev> on|off|<子字串>|-\n");
		return 1;
	}
	fd = socket(AF_INET, SOCK_DGRAM, 0);
	strncpy(ifr.ifr_name, argv[2], IFNAMSIZ - 1);
	if (!strcmp(argv[1], "gro")) {
		struct ethtool_value v = { ETHTOOL_SGRO, !strcmp(argv[3], "on") };
		do_ioctl(&v);
		v.cmd = ETHTOOL_GGRO;
		do_ioctl(&v);
		printf("gro=%u\n", v.data);
		return 0;
	}
	if (!strcmp(argv[1], "rxhash")) {
		struct ethtool_value v = { ETHTOOL_GFLAGS };
		do_ioctl(&v);
		printf("receive-hashing=%s\n", v.data & ETH_FLAG_RXHASH ? "on" : "off");
		return 0;
	}
	struct ethtool_drvinfo info = { .cmd = ETHTOOL_GDRVINFO };
	do_ioctl(&info);
	struct ethtool_gstrings *s = calloc(1, sizeof(*s) + info.n_stats * ETH_GSTRING_LEN);
	s->cmd = ETHTOOL_GSTRINGS;
	s->string_set = ETH_SS_STATS;
	s->len = info.n_stats;
	do_ioctl(s);
	struct ethtool_stats *st = calloc(1, sizeof(*st) + info.n_stats * 8);
	st->cmd = ETHTOOL_GSTATS;
	st->n_stats = info.n_stats;
	do_ioctl(st);
	for (unsigned i = 0; i < info.n_stats; i++) {
		char *name = (char *)s->data + i * ETH_GSTRING_LEN;
		if (strstr(name, argv[3]))
			printf("%s=%llu\n", name, (unsigned long long)st->data[i]);
	}
	return 0;
}
