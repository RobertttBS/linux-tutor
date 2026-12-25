// SPDX-License-Identifier: GPL-2.0
/* Ch17：在自己的函式上掛 kprobe 與 fprobe（build B3）。 */
#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/kprobes.h>
#include <linux/fprobe.h>
#include <linux/uaccess.h>

static noinline long kp_target(long x)
{
	asm volatile("" ::: "memory");
	return x * 3 + 1;
}

static int pre_hits, post_hits, entry_hits, exit_hits;

static int my_pre(struct kprobe *p, struct pt_regs *regs)
{
	if (!pre_hits++)
		pr_info("ch17 pre: pc=%pS x0=%lld irqs_disabled=%d preemptible=%d\n",
			(void *)regs->pc, (long long)regs->regs[0],
			irqs_disabled(), preemptible());
	return 0;
}

static void my_post(struct kprobe *p, struct pt_regs *regs, unsigned long flags)
{
	if (!post_hits++)
		pr_info("ch17 post: pc=%pS\n", (void *)regs->pc);
}

static u32 insn_at(void *addr)
{
	u32 v = 0;

	if (copy_from_kernel_nofault(&v, addr, sizeof(v)))
		return 0;
	return v;
}

static void dump_entry(const char *when)
{
	u32 *t = (u32 *)kp_target;

	pr_info("ch17 %s: +0=%08x +4=%08x +8=%08x\n", when,
		insn_at(t), insn_at(t + 1), insn_at(t + 2));
}

/* 在 kp_target+off 掛一個 kprobe，跑一次目標函式，再拿掉 */
static void probe_at(unsigned int off)
{
	struct kprobe kp = {
		.addr = (kprobe_opcode_t *)((char *)kp_target + off),
		.pre_handler = my_pre,
		.post_handler = my_post,
	};
	long r;
	int ret;

	pre_hits = post_hits = 0;
	ret = register_kprobe(&kp);
	pr_info("ch17 register off=%u ret=%d\n", off, ret);
	if (ret)
		return;
	dump_entry("armed");
	pr_info("ch17 saved opcode=%08x slot=%s\n", le32_to_cpu(kp.opcode),
		kp.ainsn.xol_insn ? "yes" : "no (simulate)");
	if (kp.ainsn.xol_insn)
		pr_info("ch17 slot: %08x %08x\n", insn_at(kp.ainsn.xol_insn),
			insn_at(kp.ainsn.xol_insn + 1));
	r = kp_target(13);
	pr_info("ch17 kp_target(13)=%ld pre=%d post=%d\n", r, pre_hits, post_hits);
	unregister_kprobe(&kp);
	dump_entry("removed");
}

static int fp_entry(struct fprobe *fp, unsigned long ip, unsigned long ret_ip,
		    struct ftrace_regs *fregs, void *data)
{
	*(long *)data = ftrace_regs_get_argument(fregs, 0);
	entry_hits++;
	return 0;
}

static void fp_exit(struct fprobe *fp, unsigned long ip, unsigned long ret_ip,
		    struct ftrace_regs *fregs, void *data)
{
	exit_hits++;
	pr_info("ch17 fprobe exit: arg=%ld ret=%ld\n", *(long *)data,
		(long)ftrace_regs_get_return_value(fregs));
}

static int __init kp_init(void)
{
	struct fprobe fp = {
		.entry_handler = fp_entry,
		.exit_handler = fp_exit,
		.entry_data_size = sizeof(long),
	};
	/* 經由 volatile 指標呼叫，避免編譯器把呼叫算掉 */
	long (*volatile call)(long) = kp_target;
	long r;
	int ret;

	dump_entry("before");
	probe_at(0);
	probe_at(4);
	probe_at(8);
	probe_at(12);

	ret = register_fprobe(&fp, "kp_target", NULL);
	pr_info("ch17 register_fprobe ret=%d\n", ret);
	if (!ret) {
		dump_entry("fprobe on");
		r = call(13);
		pr_info("ch17 kp_target(13)=%ld entry=%d exit=%d\n", r,
			entry_hits, exit_hits);
		unregister_fprobe(&fp);
	}
	return 0;
}

static void __exit kp_exit(void)
{
}

module_init(kp_init);
module_exit(kp_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch17 kprobe and fprobe demo");
