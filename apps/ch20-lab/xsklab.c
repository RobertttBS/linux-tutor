// Ch20 lab（AF_XDP 部分）：不用 libxdp，直接操作四個 ring。用 ARP 向 QEMU 的 10.0.2.2 問位址。
// 用法：xsklab <auto|copy|zc> [norefill]
#include <arpa/inet.h>
#include <errno.h>
#include <linux/if_link.h>
#include <linux/if_xdp.h>
#include <net/if.h>
#include <net/if_arp.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <unistd.h>
#include <bpf/bpf.h>
#include <bpf/libbpf.h>
#include "xdp.skel.h"

#define CHUNK 4096
#define NRX 16			/* 前 16 個 chunk 給 RX */
#define NTX 16			/* 後 16 個給 TX */
#define RING 16
#define die(msg) do { perror(msg); exit(1); } while (0)

struct ring { __u32 *prod, *cons, *flags; void *desc; };

static struct ring map_ring(int fd, struct xdp_ring_offset *off, __u64 pgoff, size_t esz)
{
	char *m = mmap(NULL, off->desc + RING * esz, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_POPULATE, fd, pgoff);

	if (m == MAP_FAILED) die("mmap ring");
	return (struct ring){ (void *)(m + off->producer), (void *)(m + off->consumer),
			      (void *)(m + off->flags), m + off->desc };
}

#define load(p)     __atomic_load_n(p, __ATOMIC_ACQUIRE)
#define store(p, v) __atomic_store_n(p, v, __ATOMIC_RELEASE)

static struct ring fq, cq, rx, tx;

static void show(const char *when)
{
	printf("ch20 %-10s FQ p=%u c=%u  RX p=%u c=%u  TX p=%u c=%u  CQ p=%u c=%u  fq.flags=%u\n", when,
	       load(fq.prod), load(fq.cons), load(rx.prod), load(rx.cons),
	       load(tx.prod), load(tx.cons), load(cq.prod), load(cq.cons), load(fq.flags));
}

static void arp_request(unsigned char *p, const unsigned char *mac)
{
	static const unsigned char hdr[] = { 0x08, 0x06, 0, 1, 8, 0, 6, 4, 0, 1 };

	memset(p, 0xff, 6);
	memcpy(p + 6, mac, 6);
	memcpy(p + 12, hdr, sizeof(hdr));
	memcpy(p + 22, mac, 6);
	inet_pton(AF_INET, "10.0.2.15", p + 28);
	memset(p + 32, 0, 6);
	inet_pton(AF_INET, "10.0.2.2", p + 38);
}

int main(int argc, char **argv)
{
	const char *mode = argc > 1 ? argv[1] : "auto";
	int refill = !(argc > 2 && !strcmp(argv[2], "norefill"));
	int fd, ifindex, s, i, sz = RING, err;
	struct ifreq ifr = { .ifr_name = "eth0" };
	unsigned char mac[6];
	struct xdp_umem_reg reg = {};
	struct xdp_mmap_offsets off;
	socklen_t len = sizeof(off);
	struct sockaddr_xdp sx = { .sxdp_family = AF_XDP };
	struct xdp_options opt = {};
	struct xdp_statistics st = {};
	struct xdp_bpf *skel;
	__u32 qid = 0;
	char *umem;

	/* eth0 up，拿 MAC */
	s = socket(AF_INET, SOCK_DGRAM, 0);
	if (ioctl(s, SIOCGIFFLAGS, &ifr)) die("no eth0");
	ifr.ifr_flags |= IFF_UP;
	if (ioctl(s, SIOCSIFFLAGS, &ifr)) die("up");
	if (ioctl(s, SIOCGIFHWADDR, &ifr)) die("hwaddr");
	memcpy(mac, ifr.ifr_hwaddr.sa_data, 6);
	ifindex = if_nametoindex("eth0");
	usleep(500000);

	/* 1. UMEM 和四個 ring */
	fd = socket(AF_XDP, SOCK_RAW, 0);
	if (fd < 0) die("socket");
	umem = mmap(NULL, (NRX + NTX) * CHUNK, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	reg.addr = (unsigned long)umem;
	reg.len = (NRX + NTX) * CHUNK;
	reg.chunk_size = CHUNK;
	if (setsockopt(fd, SOL_XDP, XDP_UMEM_REG, &reg, sizeof(reg))) die("UMEM_REG");
	if (setsockopt(fd, SOL_XDP, XDP_UMEM_FILL_RING, &sz, sizeof(sz))) die("FILL_RING");
	if (setsockopt(fd, SOL_XDP, XDP_UMEM_COMPLETION_RING, &sz, sizeof(sz))) die("COMP_RING");
	if (setsockopt(fd, SOL_XDP, XDP_RX_RING, &sz, sizeof(sz))) die("RX_RING");
	if (setsockopt(fd, SOL_XDP, XDP_TX_RING, &sz, sizeof(sz))) die("TX_RING");
	if (getsockopt(fd, SOL_XDP, XDP_MMAP_OFFSETS, &off, &len)) die("MMAP_OFFSETS");
	fq = map_ring(fd, &off.fr, XDP_UMEM_PGOFF_FILL_RING, sizeof(__u64));
	cq = map_ring(fd, &off.cr, XDP_UMEM_PGOFF_COMPLETION_RING, sizeof(__u64));
	rx = map_ring(fd, &off.rx, XDP_PGOFF_RX_RING, sizeof(struct xdp_desc));
	tx = map_ring(fd, &off.tx, XDP_PGOFF_TX_RING, sizeof(struct xdp_desc));

	/* 2. 先把空 frame 放進 fill ring */
	for (i = 0; i < NRX; i++)
		((__u64 *)fq.desc)[i] = (__u64)i * CHUNK;
	store(fq.prod, NRX);

	/* 3. 掛 XDP 程式，bind，把 socket 放進 XSKMAP */
	skel = xdp_bpf__open();
	if (!skel) die("open");
	bpf_program__set_autoload(skel->progs.xdp_meta, false);
	if (xdp_bpf__load(skel)) die("load");
	err = bpf_xdp_attach(ifindex, bpf_program__fd(skel->progs.xdp_to_xsk), XDP_FLAGS_DRV_MODE, NULL);
	if (err) { printf("ch20 attach 失敗 %d\n", err); return 1; }

	sx.sxdp_ifindex = ifindex;
	sx.sxdp_queue_id = 0;
	sx.sxdp_flags = XDP_USE_NEED_WAKEUP;
	if (!strcmp(mode, "copy")) sx.sxdp_flags |= XDP_COPY;
	if (!strcmp(mode, "zc"))   sx.sxdp_flags |= XDP_ZEROCOPY;
	if (bind(fd, (void *)&sx, sizeof(sx))) {
		printf("ch20 bind(%s) 失敗: errno=%d %s\n", mode, errno, strerror(errno));
		bpf_xdp_detach(ifindex, XDP_FLAGS_DRV_MODE, NULL);
		return 1;
	}
	len = sizeof(opt);
	if (getsockopt(fd, SOL_XDP, XDP_OPTIONS, &opt, &len)) die("XDP_OPTIONS");
	printf("ch20 bind(%s) 成功: zerocopy=%d\n", mode, !!(opt.flags & XDP_OPTIONS_ZEROCOPY));
	if (bpf_map_update_elem(bpf_map__fd(skel->maps.xsks), &qid, &fd, 0)) die("xskmap");
	usleep(500000);
	show("bind 後");

	/* 4. 一次送一個 ARP request，收一個 reply */
	int got = 0;
	for (i = 0; i < 40; i++) {
		__u32 tp = load(tx.prod), rc = load(rx.cons), cc = load(cq.cons), fp;
		__u64 taddr = (NRX + tp % NTX) * CHUNK;
		struct xdp_desc *d = &((struct xdp_desc *)tx.desc)[tp % RING];
		struct pollfd p = { .fd = fd, .events = POLLIN };

		arp_request((unsigned char *)umem + taddr, mac);
		*d = (struct xdp_desc){ .addr = taddr, .len = 60 };
		store(tx.prod, tp + 1);
		if (load(tx.flags) & XDP_RING_NEED_WAKEUP)
			sendto(fd, NULL, 0, MSG_DONTWAIT, NULL, 0);
		poll(&p, 1, 300);

		if (load(cq.prod) != cc)		/* 回收 TX frame */
			store(cq.cons, load(cq.prod));

		if (load(rx.prod) == rc)
			continue;
		struct xdp_desc r = ((struct xdp_desc *)rx.desc)[rc % RING];
		unsigned char *pkt = (unsigned char *)umem + r.addr;

		got++;
		if (i < 2 || i == 17)
			printf("ch20 reply #%d    RX desc addr=0x%llx (chunk %llu + %llu) len=%u arp_op=%u\n",
			       i + 1, (unsigned long long)r.addr, (unsigned long long)r.addr / CHUNK,
			       (unsigned long long)r.addr % CHUNK, r.len, pkt[21]);
		store(rx.cons, rc + 1);
		if (refill) {				/* 5. 用完還回 fill ring */
			fp = load(fq.prod);
			((__u64 *)fq.desc)[fp % RING] = r.addr / CHUNK * CHUNK;
			store(fq.prod, fp + 1);
		}
		if (i < 2)
			show("收一個後");
	}
	show("結束");
	len = sizeof(st);
	if (getsockopt(fd, SOL_XDP, XDP_STATISTICS, &st, &len)) die("STATISTICS");
	printf("ch20 送 40 收 %d%s  rx_dropped=%llu rx_ring_full=%llu fill_ring_empty=%llu\n", got,
	       refill ? "" : "（不補 fill ring）", st.rx_dropped, st.rx_ring_full, st.rx_fill_ring_empty_descs);
	bpf_xdp_detach(ifindex, XDP_FLAGS_DRV_MODE, NULL);
	return 0;
}
