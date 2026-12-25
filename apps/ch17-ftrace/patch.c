// SPDX-License-Identifier: GPL-2.0
/* Ch17 lab：讀出自己一個函式入口的機器碼。cat /sys/module/patch/parameters/show */
#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/moduleparam.h>
#include <linux/uaccess.h>

static noinline void patch_target(void)
{
	asm volatile("" ::: "memory");	/* 不讓編譯器刪掉呼叫 */
}

static int show_get(char *buf, const struct kernel_param *kp)
{
	unsigned long fn = (unsigned long)patch_target;
	u32 insn[3];
	u64 literal;

	patch_target();
	/* 函式入口前的 8 位元組和入口起 3 條指令 */
	if (copy_from_kernel_nofault(&literal, (void *)(fn - 8), 8) ||
	    copy_from_kernel_nofault(insn, (void *)fn, sizeof(insn)))
		return -EFAULT;
	return sysfs_emit(buf, "fn-8: %016llx\n+0: %08x\n+4: %08x\n+8: %08x\n",
			  literal, insn[0], insn[1], insn[2]);
}

static const struct kernel_param_ops show_ops = { .get = show_get };
module_param_cb(show, &show_ops, NULL, 0444);

static int __init patch_init(void)
{
	return 0;
}

static void __exit patch_exit(void)
{
}

module_init(patch_init);
module_exit(patch_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch17 ftrace patch site demo");
