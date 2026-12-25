// SPDX-License-Identifier: GPL-2.0
/* Ch17：lockdep 的兩種用法（build B2）。scenario=reclaim | assert | stuck */
#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/mutex.h>
#include <linux/slab.h>
#include <linux/sched/mm.h>
#include <linux/kthread.h>
#include <linux/completion.h>
#include <linux/delay.h>

static char *scenario = "reclaim";
module_param(scenario, charp, 0444);

static DEFINE_MUTEX(cache_lock);
static int entries;

/* 假裝是 shrinker：在回收記憶體的途中拿 cache_lock */
static noinline void demo_shrink(void)
{
	fs_reclaim_acquire(GFP_KERNEL);
	mutex_lock(&cache_lock);
	entries = 0;
	mutex_unlock(&cache_lock);
	fs_reclaim_release(GFP_KERNEL);
}

/* 拿著 cache_lock 配置記憶體 */
static noinline void demo_insert(gfp_t gfp)
{
	void *p;

	mutex_lock(&cache_lock);
	p = kmalloc(64, gfp);
	entries++;
	mutex_unlock(&cache_lock);
	kfree(p);
}

/* 規定呼叫者要拿著鎖 */
static noinline void add_locked(void)
{
	lockdep_assert_held(&cache_lock);
	entries++;
}

/* 拿著鎖等一個永遠不會來的 completion：不是鎖順序問題 */
static DECLARE_COMPLETION(never);

static int holder_fn(void *unused)
{
	mutex_lock(&cache_lock);
	wait_for_completion(&never);
	mutex_unlock(&cache_lock);
	return 0;
}

static int waiter_fn(void *unused)
{
	mutex_lock(&cache_lock);
	mutex_unlock(&cache_lock);
	return 0;
}

static int __init dbg_init(void)
{
	pr_info("ch17 scenario=%s\n", scenario);
	if (!strcmp(scenario, "reclaim")) {
		demo_shrink();
		pr_info("ch17 shrink path done\n");
		demo_insert(GFP_NOFS);
		pr_info("ch17 insert GFP_NOFS done\n");
		demo_insert(GFP_KERNEL);
		pr_info("ch17 insert GFP_KERNEL done\n");
	} else if (!strcmp(scenario, "assert")) {
		mutex_lock(&cache_lock);
		add_locked();
		mutex_unlock(&cache_lock);
		pr_info("ch17 locked call done\n");
		add_locked();
		pr_info("ch17 unlocked call done\n");
	} else if (!strcmp(scenario, "stuck")) {
		kthread_run(holder_fn, NULL, "ch17_holder");
		msleep(100);
		kthread_run(waiter_fn, NULL, "ch17_waiter");
		msleep(100);
		pr_info("ch17 two threads started\n");
	}
	return 0;
}

static void __exit dbg_exit(void)
{
}

module_init(dbg_init);
module_exit(dbg_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch17 lockdep demo");
