// Ch21 實驗：迴圈、stack 上限、狀態修剪。
#include "vmlinux.h"
#include <bpf/bpf_helpers.h>

char LICENSE[] SEC("license") = "GPL";

#ifndef BOUND
#define BOUND 100
#endif

/* 次數固定的迴圈 */
SEC("xdp")
int bounded(struct xdp_md *ctx)
{
	__u32 sum = 0;

	for (__u32 i = 0; i < BOUND; i++) {
		sum += i;
		barrier_var(sum);
	}
	return sum & 3;
}

/* 和 bounded 只差一行：每圈加固定值 */
SEC("xdp")
int linear(struct xdp_md *ctx)
{
	__u32 sum = 0;

	for (__u32 i = 0; i < BOUND; i++) {
		sum += 3;
		barrier_var(sum);
	}
	return sum & 3;
}

/* 次數由封包內容決定，而且沒有上限 */
SEC("xdp")
int unbounded(struct xdp_md *ctx)
{
	__u64 n = bpf_ktime_get_ns();
	__u32 sum = 0;

	while (n != 1) {
		n = (n & 1) ? 3 * n + 1 : n >> 1;
		sum++;
		barrier_var(sum);
	}
	return sum & 3;
}

/* 八個互相獨立的分支：路徑有 256 條 */
SEC("xdp")
int branches(struct xdp_md *ctx)
{
	__u64 x = bpf_ktime_get_ns();
	__u64 acc = 0;

#define STEP(b) if (x & (1ULL << (b))) { acc += 1; barrier_var(acc); }
	STEP(0) STEP(1) STEP(2) STEP(3) STEP(4) STEP(5) STEP(6) STEP(7)
	return acc > 100 ? XDP_DROP : XDP_PASS;
}

/* 同樣的分支，但最後拿 acc 當 map value 的索引：verifier 必須在意 acc */
struct val { char b[16]; };

struct {
	__uint(type, BPF_MAP_TYPE_ARRAY);
	__uint(max_entries, 1);
	__type(key, __u32);
	__type(value, struct val);
} buf SEC(".maps");

SEC("xdp")
int branches_precise(struct xdp_md *ctx)
{
	__u64 x = bpf_ktime_get_ns();
	__u64 acc = 0;
	__u32 key = 0;
	char *v = bpf_map_lookup_elem(&buf, &key);

	if (!v)
		return XDP_PASS;
	STEP(0) STEP(1) STEP(2) STEP(3) STEP(4) STEP(5) STEP(6) STEP(7)
	return v[acc] ? XDP_DROP : XDP_PASS;
}

/* 同樣的分支，但 acc 只當回傳值，沒有任何比較或索引用到它 */
SEC("xdp")
int branches_free(struct xdp_md *ctx)
{
	__u64 x = bpf_ktime_get_ns();
	__u64 acc = 0;

	STEP(0) STEP(1) STEP(2) STEP(3) STEP(4) STEP(5) STEP(6) STEP(7)
	return acc & 3;
}

/* 回 3：比較複製品 r2，看原本的 r0 有沒有一起收窄。r3 = r0 只是讓 log 印出 r0。 */
SEC("xdp")
__attribute__((naked)) int linked_mov(void)
{
	asm volatile("call 7; r2 = r0; if r2 < 16 goto +2; r0 = 2; exit; r3 = r0; r0 = 2; exit;" ::: "r0", "r1", "r2", "r3", "r4", "r5");
}

SEC("xdp")
__attribute__((naked)) int linked_and(void)
{
	asm volatile("call 7; r2 = r0; r2 &= 1; if r2 == 0 goto +2; r0 = 2; exit; r3 = r0; r0 = 2; exit;" ::: "r0", "r1", "r2", "r3", "r4", "r5");
}
