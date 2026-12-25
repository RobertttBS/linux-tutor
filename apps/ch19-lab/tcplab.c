// Ch19 實驗：在 guest 的 loopback 上做 TCP 實驗。不需要網卡，也不需要 tc 或 ss。
//   tcplab basic                        cubic 傳 4 MiB（接收端用小 read），再用 bbr 傳 1 MiB。
//                                       沒有參數時的行為，verify/ch19-*.gdb 用它
//   tcplab lo <mtu>                     設 lo 的 MTU，一個 skb 只裝一個封包
//   tcplab netem <delay_ms> <loss%> [reorder%]   在 lo 掛 netem（全部為 0 仍會掛上）
//   tcplab xfer <cc> <MiB>              用指定的擁塞控制傳資料，印 TCP_INFO 和計數器
//   tcplab mem <conns>                  接收端不讀，傳到送不動為止，印記憶體和計數器
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/if.h>
#include <linux/if_link.h>
#include <linux/pkt_sched.h>
#include <linux/rtnetlink.h>
#include <linux/sockios.h>
#include <linux/tcp.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static void die(const char *s) { perror(s); exit(1); }

static void lo_up(void)
{
	struct ifreq r = { .ifr_name = "lo" };
	int s = socket(AF_INET, SOCK_DGRAM, 0);
	if (ioctl(s, SIOCGIFFLAGS, &r)) die("SIOCGIFFLAGS");
	r.ifr_flags |= IFF_UP;
	if (ioctl(s, SIOCSIFFLAGS, &r)) die("SIOCSIFFLAGS");
	close(s);
}

static void attr(struct nlmsghdr *n, int type, const void *data, int len)
{
	struct rtattr *a = (void *)((char *)n + NLMSG_ALIGN(n->nlmsg_len));
	a->rta_type = type;
	a->rta_len = RTA_LENGTH(len);
	if (len) memcpy(RTA_DATA(a), data, len);
	n->nlmsg_len = NLMSG_ALIGN(n->nlmsg_len) + RTA_ALIGN(a->rta_len);
}

/* 設 lo 的 MTU，並把 gso_max_segs 設成 1：一個 skb 只裝一個 MSS，netem 才是逐封包丟 */
static void lo_setup(int mtu)
{
	struct { struct nlmsghdr n; struct ifinfomsg i; char buf[64]; } q = { 0 };
	struct { struct nlmsghdr n; struct nlmsgerr e; } ack;
	int s = socket(AF_NETLINK, SOCK_RAW, NETLINK_ROUTE), one = 1;

	q.n.nlmsg_len = NLMSG_LENGTH(sizeof(q.i));
	q.n.nlmsg_type = RTM_NEWLINK;
	q.n.nlmsg_flags = NLM_F_REQUEST | NLM_F_ACK;
	q.i.ifi_index = 1; /* lo */
	attr(&q.n, IFLA_MTU, &mtu, 4);
	attr(&q.n, IFLA_GSO_MAX_SEGS, &one, 4);
	if (send(s, &q, q.n.nlmsg_len, 0) < 0) die("netlink send");
	if (recv(s, &ack, sizeof(ack), 0) < 0) die("netlink recv");
	if (ack.e.error) { errno = -ack.e.error; die("lo"); }
	close(s);
}

static void netem(double delay_ms, double loss, double reorder)
{
	struct { struct nlmsghdr n; struct tcmsg t; char buf[256]; } q = { 0 };
	struct tc_netem_qopt opt = { .limit = 10000 };
	struct tc_netem_reorder ro = { 0 };
	long long ns = delay_ms * 1000000;
	struct { struct nlmsghdr n; struct nlmsgerr e; } ack;
	int s = socket(AF_NETLINK, SOCK_RAW, NETLINK_ROUTE);

	opt.loss = loss / 100 * 4294967295.0;
	if (reorder > 0) { opt.gap = 1; ro.probability = reorder / 100 * 4294967295.0; }
	q.n.nlmsg_len = NLMSG_LENGTH(sizeof(q.t));
	q.n.nlmsg_type = RTM_NEWQDISC;
	q.n.nlmsg_flags = NLM_F_REQUEST | NLM_F_ACK | NLM_F_CREATE | NLM_F_REPLACE;
	q.t.tcm_family = AF_UNSPEC;
	q.t.tcm_ifindex = 1; /* lo */
	q.t.tcm_parent = TC_H_ROOT;
	attr(&q.n, TCA_KIND, "netem", 6);
	struct rtattr *o = (void *)((char *)&q.n + NLMSG_ALIGN(q.n.nlmsg_len));
	attr(&q.n, TCA_OPTIONS, &opt, sizeof(opt));
	attr(&q.n, TCA_NETEM_LATENCY64, &ns, sizeof(ns));
	if (reorder > 0) attr(&q.n, TCA_NETEM_REORDER, &ro, sizeof(ro));
	o->rta_len = (char *)&q.n + q.n.nlmsg_len - (char *)o;
	if (send(s, &q, q.n.nlmsg_len, 0) < 0) die("netlink send");
	if (recv(s, &ack, sizeof(ack), 0) < 0) die("netlink recv");
	if (ack.e.error) { errno = -ack.e.error; die("netem"); }
	close(s);
}

/* /proc/net/netstat 與 snmp：一行欄位名，下一行數值 */
static long counter(const char *name)
{
	static const char *files[] = { "/proc/net/netstat", "/proc/net/snmp" };
	static char k[8192], v[8192];
	for (int i = 0; i < 2; i++) {
		FILE *f = fopen(files[i], "r");
		if (!f) die(files[i]);
		while (fgets(k, sizeof(k), f) && fgets(v, sizeof(v), f)) {
			char *sk, *sv;
			char *a = strtok_r(k, " \n", &sk), *b = strtok_r(v, " \n", &sv);
			while (a && b) {
				if (!strcmp(a, name)) { long r = atol(b); fclose(f); return r; }
				a = strtok_r(NULL, " \n", &sk);
				b = strtok_r(NULL, " \n", &sv);
			}
		}
		fclose(f);
	}
	return -1;
}

static const char *names[] = { "TCPHPHits", "TCPBacklogCoalesce", "TCPBacklogDrop", "TCPOFOQueue",
	"RetransSegs", "TCPTimeouts", "TCPMemoryPressures", "PruneCalled", "TCPRcvCollapsed", "RcvPruned", "OfoPruned", "TCPRcvQDrop" };
#define NC (int)(sizeof(names) / sizeof(names[0]))
static long before_[NC];
static void snap(void) { for (int i = 0; i < NC; i++) before_[i] = counter(names[i]); }
static void report(void)
{
	printf("  counters:");
	for (int i = 0; i < NC; i++) {
		long d = counter(names[i]) - before_[i];
		if (d) printf(" %s=%ld", names[i], d);
	}
	printf("\n");
}

static void sockstat(void)
{
	char line[256];
	FILE *f = fopen("/proc/net/sockstat", "r");
	while (f && fgets(line, sizeof(line), f))
		if (!strncmp(line, "TCP:", 4)) printf("  sockstat %s", line);
	if (f) fclose(f);
}

static struct sockaddr_in addr = { .sin_family = AF_INET };

static int listener(int port)
{
	int s = socket(AF_INET, SOCK_STREAM, 0), one = 1;
	setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
	addr.sin_port = htons(port);
	addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	if (bind(s, (void *)&addr, sizeof(addr))) die("bind");
	if (listen(s, 128)) die("listen");
	return s;
}

static double now_ms(void)
{
	struct timespec t;
	clock_gettime(CLOCK_MONOTONIC, &t);
	return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

/* 子行程接收，父行程傳送。rsize 是接收端每次 read 的大小。 */
static void transfer(const char *cc, long bytes, int rsize)
{
	static char buf[65536];
	int l = listener(5001);
	pid_t pid = fork();
	if (pid == 0) {
		int c = accept(l, NULL, NULL);
		while (read(c, buf, rsize) > 0)
			;
		close(c);
		_exit(0);
	}
	int s = socket(AF_INET, SOCK_STREAM, 0);
	if (cc && setsockopt(s, IPPROTO_TCP, TCP_CONGESTION, cc, strlen(cc))) die("TCP_CONGESTION");
	if (connect(s, (void *)&addr, sizeof(addr))) die("connect");
	double t0 = now_ms();
	for (long left = bytes; left > 0; ) {
		long n = write(s, buf, left < 16384 ? left : 16384);
		if (n <= 0) die("write");
		left -= n;
	}
	/* 等全部資料被 ACK */
	struct tcp_info ti;
	socklen_t len = sizeof(ti);
	for (;;) {
		int q;
		if (ioctl(s, TIOCOUTQ, &q)) die("TIOCOUTQ");
		if (!q) break;
		usleep(1000);
	}
	double t1 = now_ms();
	char ca[16] = "";
	socklen_t cl = sizeof(ca);
	getsockopt(s, IPPROTO_TCP, TCP_CONGESTION, ca, &cl);
	len = sizeof(ti);
	memset(&ti, 0, sizeof(ti));
	getsockopt(s, IPPROTO_TCP, TCP_INFO, &ti, &len);
	printf("  cc=%s time=%.0f ms  snd_cwnd=%u snd_ssthresh=%u total_retrans=%u rtt=%u us min_rtt=%u us\n",
	       ca, t1 - t0, ti.tcpi_snd_cwnd, ti.tcpi_snd_ssthresh, ti.tcpi_total_retrans,
	       ti.tcpi_rtt, ti.tcpi_min_rtt);
	printf("  pacing_rate=%llu B/s delivery_rate=%llu B/s snd_mss=%u\n",
	       (unsigned long long)ti.tcpi_pacing_rate, (unsigned long long)ti.tcpi_delivery_rate, ti.tcpi_snd_mss);
	close(s);
	waitpid(pid, NULL, 0);
	close(l);
}

/* n 條連線，接收端完全不讀；傳送端非阻塞地寫到連續 1 秒寫不進任何一條為止 */
static void memtest(int n)
{
	static char buf[16384];
	int l = listener(5002), snd[1024], rcv[1024];
	if (n > 400) n = 400;
	for (int i = 0; i < n; i++) {
		snd[i] = socket(AF_INET, SOCK_STREAM, 0);
		if (connect(snd[i], (void *)&addr, sizeof(addr))) die("connect");
		rcv[i] = accept(l, NULL, NULL);
		if (rcv[i] < 0) die("accept");
		fcntl(snd[i], F_SETFL, O_NONBLOCK);
	}
	long total = 0;
	double last = now_ms();
	while (now_ms() - last < 1000) {
		int moved = 0;
		for (int i = 0; i < n; i++) {
			long w = write(snd[i], buf, sizeof(buf));
			if (w > 0) { total += w; moved = 1; }
		}
		if (moved) last = now_ms(); else usleep(10000);
	}
	printf("  conns=%d accepted_by_write=%ld KiB (per conn %ld KiB)\n", n, total / 1024, total / 1024 / n);
	sockstat();
}

int main(int argc, char **argv)
{
	const char *mode = argc > 1 ? argv[1] : "basic";

	setvbuf(stdout, NULL, _IOLBF, 0);
	lo_up();
	if (!strcmp(mode, "lo")) {
		lo_setup(atoi(argv[2]));
	} else if (!strcmp(mode, "netem")) {
		netem(atof(argv[2]), atof(argv[3]), argc > 4 ? atof(argv[4]) : 0);
	} else if (!strcmp(mode, "xfer")) {
		snap();
		transfer(argv[2], atol(argv[3]) << 20, 65536);
		report();
	} else if (!strcmp(mode, "mem")) {
		snap();
		memtest(atoi(argv[2]));
		report();
	} else {
		snap();
		transfer(NULL, 4 << 20, 1000);
		transfer("bbr", 1 << 20, 65536);
		report();
	}
	return 0;
}
