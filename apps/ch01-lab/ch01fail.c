// SPDX-License-Identifier: GPL-2.0
/* init 回傳錯誤：module 不會留在核心裡，exit 函式也不會被呼叫。 */
#include <linux/module.h>

static int __init ch01fail_init(void)
{
	pr_info("ch01 fail: init returns -ENODEV\n");
	return -ENODEV;
}

static void __exit ch01fail_exit(void)
{
	pr_info("ch01 fail: exit called\n");
}

module_init(ch01fail_init);
module_exit(ch01fail_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch01: failing init");
