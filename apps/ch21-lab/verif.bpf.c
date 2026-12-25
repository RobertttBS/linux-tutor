// Ch21 實驗：一組 XDP 程式，有的會被 verifier 接受，有的會被拒絕。
#include "vmlinux.h"
#include <bpf/bpf_helpers.h>

char LICENSE[] SEC("license") = "GPL";

struct {
	__uint(type, BPF_MAP_TYPE_ARRAY);
	__uint(max_entries, 4);
	__type(key, __u32);
	__type(value, __u64);
} counts SEC(".maps");

/* 先檢查邊界，再讀 ethertype */
SEC("xdp")
int ok_check(struct xdp_md *ctx)
{
	void *data = (void *)(long)ctx->data;
	void *end = (void *)(long)ctx->data_end;
	unsigned char *p = data;

	if (data + 14 > end)
		return XDP_DROP;
	return p[12] == 0x08 ? XDP_PASS : XDP_TX;
}

/* 同一支，拿掉檢查 */
SEC("xdp")
int no_check(struct xdp_md *ctx)
{
	unsigned char *p = (void *)(long)ctx->data;

	return p[12] == 0x08 ? XDP_PASS : XDP_TX;
}

/* 只檢查 14 byte，卻讀第 15 byte */
SEC("xdp")
int off_by_one(struct xdp_md *ctx)
{
	void *data = (void *)(long)ctx->data;
	void *end = (void *)(long)ctx->data_end;
	unsigned char *p = data;

	if (data + 14 > end)
		return XDP_DROP;
	return p[14] ? XDP_PASS : XDP_TX;
}

/* 查 map 之後沒有判斷 NULL */
SEC("xdp")
int no_null(struct xdp_md *ctx)
{
	__u32 key = 0;
	__u64 *v = bpf_map_lookup_elem(&counts, &key);

	*v += 1;
	return XDP_PASS;
}

/* 同樣沒判斷 NULL，但 key 要到執行期才知道 */
SEC("xdp")
int no_null_var(struct xdp_md *ctx)
{
	__u32 key = ctx->rx_queue_index;
	__u64 *v = bpf_map_lookup_elem(&counts, &key);

	*v += 1;
	return XDP_PASS;
}

/* 有判斷 NULL；也是 map 查表被 inline 的觀察對象 */
SEC("xdp")
int count(struct xdp_md *ctx)
{
	__u32 key = ctx->rx_queue_index;
	__u64 *v = bpf_map_lookup_elem(&counts, &key);

	if (v)
		__sync_fetch_and_add(v, 1);
	return XDP_PASS;
}

/* x 是 0 或 8；走進 x > 0 的分支後，verifier 應該知道 x 只能是 8 */
SEC("xdp")
int __attribute__((naked)) tnum8(void)
{
	asm volatile("call %[ktime];"
		     "r0 &= 8;"
		     "if r0 > 0 goto 1f;"
		     "r1 = r0;"
		     "r0 = 1;"
		     "exit;"
		     "1: r1 = r0;"
		     "r0 = 2;"
		     "exit;"
		     :: [ktime]"i"(bpf_ktime_get_ns));
}
