// SPDX-License-Identifier: GPL-2.0
/* 用「只多開 CONFIG_SCHEDSTATS」的設定編，載入 B1：insmod 會成功，讀到的欄位卻是錯的。 */
#include <linux/module.h>
#include <linux/sched.h>

static int __init layout_init(void)
{
	pr_info("ch01 layout: module 以為 comm 在 task_struct 的偏移 %zu\n",
		offsetof(struct task_struct, comm));
	pr_info("ch01 layout: 照這個偏移讀到 comm=\"%*pE\"\n", TASK_COMM_LEN, current->comm);
	dump_stack();		/* kernel 自己印的 Comm: 才是對的 */
	return 0;
}

static void __exit layout_exit(void) { }

module_init(layout_init);
module_exit(layout_exit);
MODULE_LICENSE("GPL");
