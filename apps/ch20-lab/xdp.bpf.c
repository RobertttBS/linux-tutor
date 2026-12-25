// Ch20 lab 的 XDP 程式。只處理 ethertype 0x88b5（實驗用）和 ARP，其他一律 XDP_PASS。
#include <linux/bpf.h>
#include <linux/if_ether.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_endian.h>

#define ETH_LAB 0x88b5

struct { __uint(type, BPF_MAP_TYPE_PERCPU_ARRAY); __uint(max_entries, 8); __type(key, __u32); __type(value, __u64); } cnt SEC(".maps");
struct { __uint(type, BPF_MAP_TYPE_DEVMAP); __uint(max_entries, 4); __type(key, __u32); __type(value, __u32); } devmap SEC(".maps");
struct { __uint(type, BPF_MAP_TYPE_CPUMAP); __uint(max_entries, 4); __type(key, __u32); __type(value, struct bpf_cpumap_val); } cpumap SEC(".maps");
struct { __uint(type, BPF_MAP_TYPE_XSKMAP); __uint(max_entries, 4); __type(key, __u32); __type(value, __u32); } xsks SEC(".maps");

// veth 的硬體 metadata kfunc：只有綁定裝置的程式能呼叫
enum xdp_rss_hash_type { XDP_RSS_TYPE_NONE = 0 };	/* UAPI header 沒有匯出這個 enum */
extern int bpf_xdp_metadata_rx_hash(const struct xdp_md *ctx, __u32 *hash,
				    enum xdp_rss_hash_type *rss_type) __ksym;
__u64 meta_ok, meta_err;
int meta_last_err;

static __always_inline struct ethhdr *lab_frame(struct xdp_md *ctx)
{
	void *data = (void *)(long)ctx->data, *end = (void *)(long)ctx->data_end;
	struct ethhdr *eth = data;

	if ((void *)(eth + 1) > end || eth->h_proto != bpf_htons(ETH_LAB))
		return 0;
	return eth;
}

static __always_inline void count(__u32 key)
{
	__u64 *v = bpf_map_lookup_elem(&cnt, &key);

	if (v)
		(*v)++;
}

SEC("xdp") int xdp_pass(struct xdp_md *ctx) { if (lab_frame(ctx)) count(0); return XDP_PASS; }
SEC("xdp") int xdp_drop(struct xdp_md *ctx) { if (!lab_frame(ctx)) return XDP_PASS; count(1); return XDP_DROP; }

SEC("xdp") int xdp_tx(struct xdp_md *ctx)
{
	struct ethhdr *eth = lab_frame(ctx);
	unsigned char tmp[ETH_ALEN];

	if (!eth)
		return XDP_PASS;
	__builtin_memcpy(tmp, eth->h_dest, ETH_ALEN);
	__builtin_memcpy(eth->h_dest, eth->h_source, ETH_ALEN);
	__builtin_memcpy(eth->h_source, tmp, ETH_ALEN);
	count(2);
	return XDP_TX;
}

SEC("xdp") int xdp_to_dev(struct xdp_md *ctx)
{
	if (!lab_frame(ctx))
		return XDP_PASS;
	count(3);
	return bpf_redirect_map(&devmap, 0, 0);
}

SEC("xdp") int xdp_to_cpu(struct xdp_md *ctx)
{
	if (!lab_frame(ctx))
		return XDP_PASS;
	count(4);
	return bpf_redirect_map(&cpumap, 1, 0);
}

SEC("xdp") int xdp_meta(struct xdp_md *ctx)
{
	enum xdp_rss_hash_type type = 0;
	__u32 hash = 0;
	int err;

	if (!lab_frame(ctx))
		return XDP_PASS;
	err = bpf_xdp_metadata_rx_hash(ctx, &hash, &type);
	if (err) {
		meta_err++;
		meta_last_err = err;
	} else {
		meta_ok++;
	}
	return XDP_DROP;
}

// AF_XDP：只把 ARP 交給 socket，其他照常走 kernel stack
SEC("xdp") int xdp_to_xsk(struct xdp_md *ctx)
{
	void *data = (void *)(long)ctx->data, *end = (void *)(long)ctx->data_end;
	struct ethhdr *eth = data;

	if ((void *)(eth + 1) > end || eth->h_proto != bpf_htons(ETH_P_ARP))
		return XDP_PASS;
	return bpf_redirect_map(&xsks, ctx->rx_queue_index, XDP_PASS);
}

char _license[] SEC("license") = "GPL";
