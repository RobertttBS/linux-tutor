// SPDX-License-Identifier: GPL-2.0
/* 故意寫壞的小 module：給 W=1 和 sparse 看的，不要載入。 */
#include <linux/module.h>

static const int demo_limit = 8;

int demo_copy(int __user *p)
{
	int unused;

	return *(int *)p;
}

MODULE_DESCRIPTION("ch25 lab: deliberately bad module for W=1 and sparse");
MODULE_LICENSE("GPL");
