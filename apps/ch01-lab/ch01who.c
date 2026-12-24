// SPDX-License-Identifier: GPL-2.0
/* 印出這段程式在哪個 exception level 執行，以及是誰呼叫了 module_init 指定的函式。 */
#include <linux/module.h>
#include <asm/sysreg.h>

static int __init ch01who_init(void)
{
	pr_info("ch01 CurrentEL=%llu\n", read_sysreg(CurrentEL) >> 2);
	pr_info("ch01 caller of init: %pS\n", __builtin_return_address(0));
	dump_stack();
	return 0;
}

static void __exit ch01who_exit(void)
{
}

module_init(ch01who_init);
module_exit(ch01who_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch01: exception level and init path");
