// Ch21 實驗：hash、per-CPU array、ringbuf。
#include "vmlinux.h"
#include <bpf/bpf_helpers.h>

char LICENSE[] SEC("license") = "GPL";

struct {
	__uint(type, BPF_MAP_TYPE_HASH);
	__uint(max_entries, 64);
	__type(key, __u32);
	__type(value, __u64);
} h SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_PERCPU_ARRAY);
	__uint(max_entries, 1);
	__type(key, __u32);
	__type(value, __u64);
} pc SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_RINGBUF);
	__uint(max_entries, 4096);
} rb SEC(".maps");

struct event { __u32 pid; __u32 seq; };

SEC("xdp")
int produce(struct xdp_md *ctx)
{
	__u32 key = 7, zero = 0;
	__u64 one = 1, *v;

	v = bpf_map_lookup_elem(&h, &key);
	if (v)
		__sync_fetch_and_add(v, 1);
	else
		bpf_map_update_elem(&h, &key, &one, BPF_NOEXIST);

	v = bpf_map_lookup_elem(&pc, &zero);
	if (v)
		*v += 1;

	struct event *e = bpf_ringbuf_reserve(&rb, sizeof(*e), 0);

	if (!e)
		return XDP_DROP;
	e->pid = bpf_get_current_pid_tgid() >> 32;
	e->seq = v ? *v : 0;
	bpf_ringbuf_submit(e, 0);
	return XDP_PASS;
}
