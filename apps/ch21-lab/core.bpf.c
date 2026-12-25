// Ch21 實驗：CO-RE。故意用一個「欄位位置是錯的」task_struct 定義。
#include <linux/bpf.h>
#include <linux/types.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_core_read.h>

char LICENSE[] SEC("license") = "GPL";

struct task_struct {
	int pid;		/* 在這份定義裡 pid 在 offset 0 */
	int tgid;
} __attribute__((preserve_access_index));

int seen_pid;

SEC("raw_tp/sys_enter")
int read_pid(void *ctx)
{
	struct task_struct *t = (void *)bpf_get_current_task_btf();

	seen_pid = t->tgid;
	return 0;
}
