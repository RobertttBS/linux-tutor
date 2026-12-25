// Ch20 lab（veth 部分）：兩對 veth，量 XDP 各種結果。在 guest 裡跑。
#include <arpa/inet.h>
#include <errno.h>
#include <linux/bpf.h>
#include <linux/if_link.h>
#include <linux/if_packet.h>
#include <linux/rtnetlink.h>
#include <linux/veth.h>
#include <net/if.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/socket.h>
#include <unistd.h>
#include <bpf/bpf.h>
#include <bpf/libbpf.h>
#include "xdp.skel.h"

#define ETH_LAB 0x88b5
#define N 100
#define die(msg) do { perror(msg); exit(1); } while (0)

static struct xdp_bpf *skel;

static void put(const char *path, const char *val)
{
	FILE *f = fopen(path, "w");
	if (!f) return;
	fputs(val, f);
	fclose(f);
}

static struct rtattr *attr(struct nlmsghdr *n, int type, const void *data, int len)
{
	struct rtattr *a = (void *)((char *)n + NLMSG_ALIGN(n->nlmsg_len));
	a->rta_type = type;
	a->rta_len = RTA_LENGTH(len);
	if (len) memcpy(RTA_DATA(a), data, len);
	n->nlmsg_len = NLMSG_ALIGN(n->nlmsg_len) + RTA_ALIGN(a->rta_len);
	return a;
}

static void nest_end(struct nlmsghdr *n, struct rtattr *a)
{
	a->rta_len = (char *)n + n->nlmsg_len - (char *)a;
}

static void veth_add(const char *a, const char *b)
{
	struct { struct nlmsghdr n; struct ifinfomsg i; char buf[256]; } req = {
		.n = { .nlmsg_len = NLMSG_LENGTH(sizeof(struct ifinfomsg)), .nlmsg_type = RTM_NEWLINK,
		       .nlmsg_flags = NLM_F_REQUEST | NLM_F_CREATE | NLM_F_EXCL | NLM_F_ACK } };
	struct rtattr *info, *data, *peer;
	char ack[512];
	int s = socket(AF_NETLINK, SOCK_RAW, NETLINK_ROUTE);

	attr(&req.n, IFLA_IFNAME, a, strlen(a) + 1);
	info = attr(&req.n, IFLA_LINKINFO, NULL, 0);
	attr(&req.n, IFLA_INFO_KIND, "veth", 5);
	data = attr(&req.n, IFLA_INFO_DATA, NULL, 0);
	peer = attr(&req.n, VETH_INFO_PEER, NULL, 0);
	req.n.nlmsg_len += sizeof(struct ifinfomsg);	/* peer 的 ifinfomsg，全 0 */
	attr(&req.n, IFLA_IFNAME, b, strlen(b) + 1);
	nest_end(&req.n, peer);
	nest_end(&req.n, data);
	nest_end(&req.n, info);
	if (send(s, &req, req.n.nlmsg_len, 0) < 0 || recv(s, ack, sizeof(ack), 0) < 0)
		die("netlink");
	if (((struct nlmsgerr *)NLMSG_DATA(ack))->error) {
		fprintf(stderr, "veth add: %d\n", ((struct nlmsgerr *)NLMSG_DATA(ack))->error);
		exit(1);
	}
	close(s);
}

static void link_up(const char *name)
{
	struct ifreq ifr = {};
	int s = socket(AF_INET, SOCK_DGRAM, 0);

	strcpy(ifr.ifr_name, name);
	if (ioctl(s, SIOCGIFFLAGS, &ifr)) die("SIOCGIFFLAGS");
	ifr.ifr_flags |= IFF_UP;
	if (ioctl(s, SIOCSIFFLAGS, &ifr)) die("SIOCSIFFLAGS");
	close(s);
}

static int rx_open(const char *name)
{
	struct sockaddr_ll sll = { .sll_family = AF_PACKET, .sll_protocol = htons(ETH_LAB),
				   .sll_ifindex = if_nametoindex(name) };
	int s = socket(AF_PACKET, SOCK_RAW | SOCK_NONBLOCK, 0), sz = 1 << 20;

	setsockopt(s, SOL_SOCKET, SO_RCVBUF, &sz, sizeof(sz));
	if (bind(s, (void *)&sll, sizeof(sll))) die("bind");
	return s;
}

/* 只數收進來的，不數自己送出的 */
static int rx_count(int s)
{
	struct sockaddr_ll from;
	socklen_t len;
	char buf[2048];
	int n = 0;

	usleep(300000);
	for (;;) {
		len = sizeof(from);
		if (recvfrom(s, buf, sizeof(buf), 0, (void *)&from, &len) < 0)
			break;
		if (from.sll_pkttype != PACKET_OUTGOING)
			n++;
	}
	close(s);
	return n;
}

static void frame_init(unsigned char *f, int len)
{
	memset(f, 0, len);
	memset(f, 0xff, 6);			/* dst: broadcast */
	memcpy(f + 6, "\x02\x00\x00\x00\x00\x01", 6);
	f[12] = ETH_LAB >> 8;
	f[13] = ETH_LAB & 0xff;
}

static void tx(const char *name, int n)
{
	struct sockaddr_ll sll = { .sll_family = AF_PACKET, .sll_ifindex = if_nametoindex(name), .sll_halen = 6 };
	unsigned char f[64];
	int s = socket(AF_PACKET, SOCK_RAW, 0), i;

	frame_init(f, sizeof(f));
	for (i = 0; i < n; i++)
		if (sendto(s, f, sizeof(f), 0, (void *)&sll, sizeof(sll)) < 0)
			die("sendto");
	close(s);
}

static unsigned long long counter(__u32 key)
{
	__u64 v[256] = {}, sum = 0, zero[256] = {};
	int fd = bpf_map__fd(skel->maps.cnt), i;

	bpf_map_lookup_elem(fd, &key, v);
	for (i = 0; i < libbpf_num_possible_cpus(); i++)
		sum += v[i];
	bpf_map_update_elem(fd, &key, zero, 0);
	return sum;
}

static void attach(const char *name, struct bpf_program *p, int flags)
{
	int err = bpf_xdp_attach(if_nametoindex(name), bpf_program__fd(p), flags, NULL);

	if (err) { fprintf(stderr, "attach %s: %d\n", name, err); exit(1); }
}

static void detach(const char *name, int flags)
{
	bpf_xdp_detach(if_nametoindex(name), flags, NULL);
}

#define TRACEFS "/sys/kernel/tracing/"
static void trace_reset(void) { put(TRACEFS "trace", "\n"); }

/* 印出含 key 的 tracepoint 行（去掉時間和行程欄位），最多 max 行，並印總行數 */
static void trace_show(const char *key, int max)
{
	char line[512];
	int n = 0;
	FILE *f = fopen(TRACEFS "trace", "r");

	while (f && fgets(line, sizeof(line), f)) {
		char *p = strstr(line, key);
		if (!p || line[0] == '#')
			continue;
		if (n++ < max)
			printf("ch20     trace %s", p);
	}
	if (f) fclose(f);
	printf("ch20     trace %s 共 %d 行\n", key, n);
}

#define DRV XDP_FLAGS_DRV_MODE
#define SKB XDP_FLAGS_SKB_MODE

int main(void)
{
	int s, i, idx;
	__u32 k0 = 0;

	put("/proc/sys/net/ipv6/conf/all/disable_ipv6", "1");
	put("/proc/sys/net/ipv6/conf/default/disable_ipv6", "1");
	mount("nodev", "/sys/kernel/tracing", "tracefs", 0, NULL);
	put(TRACEFS "events/xdp/enable", "1");

	veth_add("veth0", "veth1");
	veth_add("veth2", "veth3");
	for (i = 0; i < 4; i++) {
		char n[8];
		snprintf(n, sizeof(n), "veth%d", i);
		link_up(n);
	}
	usleep(200000);

	skel = xdp_bpf__open();
	if (!skel) die("open");
	/* metadata kfunc 要綁定裝置才能載入 */
	bpf_program__set_ifindex(skel->progs.xdp_meta, if_nametoindex("veth1"));
	bpf_program__set_flags(skel->progs.xdp_meta, BPF_F_XDP_DEV_BOUND_ONLY);
	if (xdp_bpf__load(skel)) die("load");

	s = rx_open("veth1");
	tx("veth0", N);
	printf("ch20 A 沒掛程式        veth1 收到 %d\n", rx_count(s));

	attach("veth1", skel->progs.xdp_drop, DRV);
	s = rx_open("veth1");
	tx("veth0", N);
	printf("ch20 B native DROP     程式看到 %llu，veth1 收到 %d\n", counter(1), rx_count(s));
	detach("veth1", DRV);

	attach("veth1", skel->progs.xdp_drop, SKB);
	s = rx_open("veth1");
	tx("veth0", N);
	printf("ch20 C generic DROP    程式看到 %llu，veth1 收到 %d\n", counter(1), rx_count(s));
	detach("veth1", SKB);

	attach("veth1", skel->progs.xdp_tx, DRV);
	s = rx_open("veth0");
	trace_reset();
	tx("veth0", N);
	printf("ch20 D XDP_TX 對端沒程式  程式看到 %llu，veth0 收到 %d\n", counter(2), rx_count(s));
	trace_show("xdp_bulk_tx", 1);
	attach("veth0", skel->progs.xdp_pass, DRV);
	s = rx_open("veth0");
	trace_reset();
	tx("veth0", N);
	printf("ch20 D XDP_TX 對端掛 PASS  程式看到 %llu，veth0 收到 %d\n", counter(2), rx_count(s));
	trace_show("xdp_bulk_tx", 1);
	detach("veth0", DRV);
	detach("veth1", DRV);
	counter(0);

	idx = if_nametoindex("veth2");
	if (bpf_map_update_elem(bpf_map__fd(skel->maps.devmap), &k0, &idx, 0)) die("devmap");
	attach("veth1", skel->progs.xdp_to_dev, DRV);
	s = rx_open("veth3");
	trace_reset();
	tx("veth0", N);
	printf("ch20 E redirect veth3 沒程式  程式看到 %llu，veth3 收到 %d\n", counter(3), rx_count(s));
	trace_show("xdp_redirect_err", 1);
	attach("veth3", skel->progs.xdp_pass, DRV);
	s = rx_open("veth3");
	trace_reset();
	tx("veth0", N);
	printf("ch20 E redirect veth3 掛 PASS  程式看到 %llu，veth3 收到 %d\n", counter(3), rx_count(s));
	trace_show("xdp_redirect:", 1);
	trace_show("xdp_devmap_xmit", 1);
	detach("veth1", DRV);
	counter(0);

	/* 批次：live frames 模式讓同一個 NAPI 式迴圈連續 redirect 40 個 frame */
	{
		unsigned char f[64];
		LIBBPF_OPTS(bpf_test_run_opts, o, .flags = BPF_F_TEST_XDP_LIVE_FRAMES,
			    .repeat = 40, .batch_size = 40);
		struct xdp_md ctx = { .data_end = sizeof(f), .ingress_ifindex = if_nametoindex("veth1") };

		frame_init(f, sizeof(f));
		o.data_in = f;
		o.data_size_in = sizeof(f);
		o.ctx_in = &ctx;
		o.ctx_size_in = sizeof(ctx);
		s = rx_open("veth3");
		trace_reset();
		i = bpf_prog_test_run_opts(bpf_program__fd(skel->progs.xdp_to_dev), &o);
		printf("ch20 F live frames 40 個  ret=%d 程式看到 %llu，veth3 收到 %d\n", i, counter(3), rx_count(s));
		trace_show("xdp_devmap_xmit", 4);
	}
	detach("veth3", DRV);
	counter(0);

	{
		struct bpf_cpumap_val v = { .qsize = 192 };
		__u32 cpu = 1;

		if (bpf_map_update_elem(bpf_map__fd(skel->maps.cpumap), &cpu, &v, 0)) die("cpumap");
		attach("veth1", skel->progs.xdp_to_cpu, DRV);
		s = rx_open("veth1");
		trace_reset();
		tx("veth0", N);
		printf("ch20 G cpumap CPU1     程式看到 %llu，veth1 收到 %d\n", counter(4), rx_count(s));
		trace_show("xdp_cpumap_enqueue", 1);
		trace_show("xdp_cpumap_kthread", 1);
		bpf_map_delete_elem(bpf_map__fd(skel->maps.cpumap), &cpu);
		detach("veth1", DRV);
	}

	attach("veth1", skel->progs.xdp_meta, DRV);
	tx("veth0", N);
	usleep(300000);
	printf("ch20 H rx_hash kfunc（來自 skb）  ok=%llu err=%llu\n", skel->bss->meta_ok, skel->bss->meta_err);
	detach("veth1", DRV);
	return 0;
}
