// SPDX-License-Identifier: GPL-2.0
// Ch9 lab（build B2）：scenario=abba | irq | hardirq | wait | sleep。每個 case 都在單一路徑上，不會真的卡死。
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/spinlock.h>
#include <linux/irq_work.h>

static char *scenario = "abba";
module_param(scenario, charp, 0444);

static DEFINE_MUTEX(lock_a);
static DEFINE_MUTEX(lock_b);

static noinline void path_ab(void)
{
	mutex_lock(&lock_a);
	mutex_lock(&lock_b);
	mutex_unlock(&lock_b);
	mutex_unlock(&lock_a);
}

static noinline void path_ba(void)
{
	mutex_lock(&lock_b);
	mutex_lock(&lock_a);
	mutex_unlock(&lock_a);
	mutex_unlock(&lock_b);
}

static DEFINE_SPINLOCK(stat_lock);

static void stat_irq(struct irq_work *w)
{
	spin_lock(&stat_lock);
	spin_unlock(&stat_lock);
}

static struct irq_work work = IRQ_WORK_INIT_HARD(stat_irq);

static DEFINE_RAW_SPINLOCK(raw_stat_lock);

static void raw_stat_irq(struct irq_work *w)
{
	raw_spin_lock(&raw_stat_lock);
	raw_spin_unlock(&raw_stat_lock);
}

static struct irq_work raw_work = IRQ_WORK_INIT_HARD(raw_stat_irq);

static DEFINE_RAW_SPINLOCK(raw);
static DEFINE_SPINLOCK(normal);

static int __init ld_init(void)
{
	pr_info("ch09 lockdep scenario=%s\n", scenario);
	if (!strcmp(scenario, "abba")) {
		path_ab();
		pr_info("ch09 lockdep path_ab done\n");
		path_ba();
		pr_info("ch09 lockdep path_ba done\n");
	} else if (!strcmp(scenario, "irq")) {
		irq_work_queue(&raw_work);
		irq_work_sync(&raw_work);
		raw_spin_lock(&raw_stat_lock);	/* 中斷開著 */
		raw_spin_unlock(&raw_stat_lock);
	} else if (!strcmp(scenario, "hardirq")) {
		irq_work_queue(&work);	/* 硬中斷裡拿 spinlock_t */
		irq_work_sync(&work);
	} else if (!strcmp(scenario, "wait")) {
		raw_spin_lock(&raw);
		spin_lock(&normal);
		spin_unlock(&normal);
		raw_spin_unlock(&raw);
	} else if (!strcmp(scenario, "sleep")) {
		spin_lock(&normal);
		mutex_lock(&lock_a);
		mutex_unlock(&lock_a);
		spin_unlock(&normal);
	}
	pr_info("ch09 lockdep end\n");
	return 0;
}
static void __exit ld_exit(void)
{
}
module_init(ld_init);
module_exit(ld_exit);
MODULE_LICENSE("GPL");
