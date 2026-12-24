// SPDX-License-Identifier: GPL-2.0
/* 印出 kernel stack 的位置；看 stack 快取重用；overflow=1 時故意遞迴到爆。 */
#include <asm/neon.h>
#include <linux/delay.h>
#include <linux/kthread.h>
#include <linux/module.h>
#include <linux/sched/task_stack.h>
#include <linux/vmalloc.h>

static int overflow;
module_param(overflow, int, 0);
static int atomic;
module_param(atomic, int, 0);

static int show(void *arg)
{
	struct vm_struct *vm = task_stack_vm_area(current);

	pr_info("ch04 kthread %ld: stack=%px..%px cpu=%d\n", (long)arg,
		current->stack, current->stack + THREAD_SIZE, raw_smp_processor_id());
	pr_info("ch04 kthread %ld: vm area size=%lu pages=%u mm=%d\n", (long)arg,
		vm->size, vm->nr_pages, current->mm != NULL);
	return 0;
}

static noinline long recurse(long depth)
{
	volatile char pad[256];

	pad[0] = depth;
	if (depth < 1000000)
		return recurse(depth + 1) + pad[0];
	return pad[0];
}

static int __init stk_init(void)
{
	long i;

	pr_info("ch04 THREAD_SIZE=%lu THREAD_ALIGN=%lu\n", THREAD_SIZE, (unsigned long)THREAD_ALIGN);
	pr_info("ch04 current=%px &current->thread_info=%px same=%d\n",
		current, current_thread_info(), (void *)current == (void *)current_thread_info());
	pr_info("ch04 sp=%lx stack=%px bit14 of sp=%lu\n", current_stack_pointer,
		current->stack, (current_stack_pointer >> THREAD_SHIFT) & 1);

	/* kernel 借用 FP/SIMD 暫存器：user 的值先存回記憶體，之後要重新載入 */
	{
		int before = test_thread_flag(TIF_FOREIGN_FPSTATE);

		kernel_neon_begin(NULL);
		kernel_neon_end(NULL);
		pr_info("ch04 TIF_FOREIGN_FPSTATE before=%d after kernel_neon_begin/end=%d\n",
			before, test_thread_flag(TIF_FOREIGN_FPSTATE));
	}

	/* 故意在不能切換的地方睡覺 */
	if (atomic) {
		preempt_disable();
		msleep(1);
		preempt_enable();
	}

	/* 一個接一個建立、結束：第二個會不會拿到第一個的 stack？ */
	for (i = 1; i <= 3; i++) {
		struct task_struct *t = kthread_create(show, (void *)i, "ch04-%ld", i);

		if (IS_ERR(t))
			return PTR_ERR(t);
		kthread_bind(t, 0);
		wake_up_process(t);
		msleep(200);
	}
	if (overflow)
		pr_info("ch04 recurse=%ld\n", recurse(0));
	return 0;
}

static void __exit stk_exit(void) { }

module_init(stk_init);
module_exit(stk_exit);
MODULE_LICENSE("GPL");
