// SPDX-License-Identifier: GPL-2.0
/*
 * Ch26 案例三（lockdep）。/sys/kernel/debug/ledger/cmd 寫入：
 *   deposit   存款（拿兩把鎖）
 *   audit     對帳（拿同樣兩把鎖）
 *   queue     排一筆待寫的紀錄
 *   flush     把待寫的紀錄寫出
 *   reload    換設定（另一組兩把鎖）
 *   rotate    換紀錄檔（另一組兩把鎖）
 * 參數 delay_ms：拿到第一把鎖後先睡一下，讓死結容易發生。
 * make FIX=y 編出修好的版本。
 * make FIX=y NAIVE=y 編出「只把迴圈搬到鎖外」的錯誤修法，用來重現它的 double free。
 */
#include <linux/module.h>
#include <linux/debugfs.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/list.h>
#include <linux/mutex.h>
#include <linux/spinlock.h>
#include <linux/delay.h>

static unsigned int delay_ms;
module_param(delay_ms, uint, 0644);

static DEFINE_MUTEX(account_lock);
static DEFINE_MUTEX(audit_lock);
static long balance, audited;

static DEFINE_MUTEX(cfg_lock);
static DEFINE_MUTEX(log_lock);
static long cfg_gen, log_gen;

struct pending {
	struct list_head node;
	long amount;
};
static LIST_HEAD(pending_list);
static DEFINE_SPINLOCK(pending_lock);
static char *last_line;
static struct dentry *dir;

static noinline void do_deposit(void)
{
	mutex_lock(&account_lock);
	msleep(delay_ms);
	mutex_lock(&audit_lock);
	balance += 10;
	audited += 10;
	mutex_unlock(&audit_lock);
	mutex_unlock(&account_lock);
}

static noinline void do_audit(void)
{
#ifdef FIXED
	mutex_lock(&account_lock);
	msleep(delay_ms);
	mutex_lock(&audit_lock);
#else
	mutex_lock(&audit_lock);
	msleep(delay_ms);
	mutex_lock(&account_lock);
#endif
	audited = balance;
	mutex_unlock(&account_lock);
	mutex_unlock(&audit_lock);
}

static noinline void do_reload(void)
{
	mutex_lock(&cfg_lock);
	mutex_lock(&log_lock);
	cfg_gen++;
	mutex_unlock(&log_lock);
	mutex_unlock(&cfg_lock);
}

static noinline void do_rotate(void)
{
#ifdef FIXED
	mutex_lock(&cfg_lock);
	mutex_lock(&log_lock);
#else
	mutex_lock(&log_lock);
	mutex_lock(&cfg_lock);
#endif
	log_gen++;
	mutex_unlock(&cfg_lock);
	mutex_unlock(&log_lock);
}

/* 看起來只是格式化一行字，裡面其實會配置記憶體 */
static noinline void record_line(long amount)
{
#if defined(FIXED) && !defined(NAIVE)
	char *line = kasprintf(GFP_KERNEL, "amount=%ld", amount);

	if (!line)
		return;
	spin_lock(&pending_lock);
	swap(last_line, line);		/* last_line 仍由 pending_lock 保護 */
	spin_unlock(&pending_lock);
	kfree(line);			/* 換出來的舊值，只有自己拿得到 */
#else
	kfree(last_line);
	last_line = kasprintf(GFP_KERNEL, "amount=%ld", amount);
#endif
}

static noinline void do_flush(void)
{
	struct pending *p, *n;
#ifdef FIXED
	LIST_HEAD(batch);

	spin_lock(&pending_lock);
	list_splice_init(&pending_list, &batch);
	spin_unlock(&pending_lock);

	list_for_each_entry_safe(p, n, &batch, node) {
		record_line(p->amount);
		kfree(p);
	}
#else
	spin_lock(&pending_lock);
	list_for_each_entry_safe(p, n, &pending_list, node) {
		list_del(&p->node);
		record_line(p->amount);
		kfree(p);
	}
	spin_unlock(&pending_lock);
#endif
}

static int do_queue(void)
{
	struct pending *p = kmalloc_obj(*p);

	if (!p)
		return -ENOMEM;
	p->amount = 10;
	spin_lock(&pending_lock);
	list_add_tail(&p->node, &pending_list);
	spin_unlock(&pending_lock);
	return 0;
}

static ssize_t cmd_write(struct file *file, const char __user *ubuf,
			 size_t len, loff_t *ppos)
{
	char buf[16];
	int ret = 0;

	if (len >= sizeof(buf))
		return -EINVAL;
	if (copy_from_user(buf, ubuf, len))
		return -EFAULT;
	buf[len] = '\0';

	if (sysfs_streq(buf, "deposit"))
		do_deposit();
	else if (sysfs_streq(buf, "audit"))
		do_audit();
	else if (sysfs_streq(buf, "queue"))
		ret = do_queue();
	else if (sysfs_streq(buf, "flush"))
		do_flush();
	else if (sysfs_streq(buf, "reload"))
		do_reload();
	else if (sysfs_streq(buf, "rotate"))
		do_rotate();
	else
		ret = -EINVAL;
	return ret ? ret : len;
}

static const struct file_operations cmd_fops = {
	.owner = THIS_MODULE,
	.write = cmd_write,
};

static int __init ledger_init(void)
{
	dir = debugfs_create_dir("ledger", NULL);
	debugfs_create_file("cmd", 0200, dir, NULL, &cmd_fops);
	return 0;
}

static void __exit ledger_exit(void)
{
	struct pending *p, *n;

	debugfs_remove_recursive(dir);
	list_for_each_entry_safe(p, n, &pending_list, node)
		kfree(p);
	kfree(last_line);
}

module_init(ledger_init);
module_exit(ledger_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch26 lockdep case");
