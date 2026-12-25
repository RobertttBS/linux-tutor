// SPDX-License-Identifier: GPL-2.0
/* Ch17：printk、WARN、oops。用法：insmod oops.ko mode=log|warn|null|leaf|bug */
#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/printk.h>
#include <linux/ratelimit.h>

static char *mode = "log";
module_param(mode, charp, 0444);

struct box {
	long id;
	long value;
};

static struct box *nobox;	/* 一直是 NULL */

/* 葉函式：不呼叫任何函式 */
static noinline long box_value(struct box *b)
{
	return READ_ONCE(b->value);
}

static noinline long box_sum(struct box *b)
{
	long v = box_value(b);

	pr_info("ch17 sum=%ld\n", v);
	return v + 1;
}

/* 非葉函式在解參考之前先呼叫過別人 */
static noinline long box_log_value(struct box *b)
{
	pr_info("ch17 reading box\n");
	return READ_ONCE(b->value);
}

static noinline long box_total(struct box *b)
{
	long v = box_log_value(b);

	pr_info("ch17 total=%ld\n", v);
	return v + 1;
}

static void log_levels(void)
{
	int i;

	pr_err("ch17 log err\n");
	pr_warn("ch17 log warn\n");
	pr_info("ch17 log info\n");
	pr_debug("ch17 log debug\n");
	for (i = 0; i < 100; i++)
		pr_info_ratelimited("ch17 ratelimited i=%d\n", i);
	pr_info("ch17 cont part1");
	pr_cont(" part2\n");
}

static void warn_demo(void)
{
	int i;

	for (i = 0; i < 3; i++)
		if (WARN_ON_ONCE(i >= 0))
			pr_info("ch17 warn_on_once returned true, i=%d\n", i);
	WARN(1, "ch17 custom message value=%d\n", 42);
}

static int __init oops_init(void)
{
	if (!strcmp(mode, "log"))
		log_levels();
	else if (!strcmp(mode, "warn"))
		warn_demo();
	else if (!strcmp(mode, "leaf"))
		return box_sum(nobox);
	else if (!strcmp(mode, "null"))
		return box_total(nobox);
	else if (!strcmp(mode, "bug"))
		BUG_ON(nobox == NULL);
	pr_info("ch17 init done\n");
	return 0;
}

static void __exit oops_exit_mod(void)
{
}

module_init(oops_init);
module_exit(oops_exit_mod);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch17 oops demo");
