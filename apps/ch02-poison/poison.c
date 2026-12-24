// SPDX-License-Identifier: GPL-2.0
/* Ch2 第 1 回：list_del() 之後節點裡是什麼。 */
#include <linux/module.h>
#include <linux/list.h>

static LIST_HEAD(demo);
static struct list_head node;

static int __init poison_init(void)
{
	list_add(&node, &demo);
	list_del(&node);
	pr_info("ch02 after list_del: next=%px prev=%px\n", node.next, node.prev);
	pr_info("ch02 walking the deleted node...\n");
	pr_info("ch02 value=%px\n", READ_ONCE(node.next->next));
	return 0;
}
module_init(poison_init);
MODULE_LICENSE("GPL");
