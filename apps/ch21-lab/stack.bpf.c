// Ch21 實驗：超過 512 byte 的 stack frame。
#include "vmlinux.h"
#include <bpf/bpf_helpers.h>

char LICENSE[] SEC("license") = "GPL";

SEC("xdp")
int stack768(struct xdp_md *ctx)
{
	char buf[768];

	/* 把整塊交給 helper，編譯器就不能把陣列拆掉 */
	if (bpf_probe_read_kernel(buf, sizeof(buf), 0) == 0)
		return XDP_DROP;
	return buf[ctx->rx_queue_index & 511] ? XDP_DROP : XDP_PASS;
}
