// SPDX-License-Identifier: GPL-2.0
/*
 * Ch26 案例一（oops）。/sys/kernel/debug/tally/ 底下：
 *   cmd  寫入 "add <name>" | "hit <name>" | "reset <name>"
 *   show 列出每個計數器
 * make FIX=y 編出修好的版本。
 */
#include <linux/module.h>
#include <linux/debugfs.h>
#include <linux/seq_file.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/list.h>
#include <linux/mutex.h>

struct tally_stats {
	u64 first_ns;
	u64 last_ns;
	u64 hits;
};

struct tally {
	struct list_head node;
	struct tally_stats *stats;
	char name[16];
};

static LIST_HEAD(tallies);
static DEFINE_MUTEX(tally_lock);
static struct dentry *dir;

static struct tally *tally_find(const char *name)
{
	struct tally *t;

	list_for_each_entry(t, &tallies, node)
		if (!strcmp(t->name, name))
			return t;
	return NULL;
}

static int tally_add(const char *name)
{
	struct tally *t = kzalloc_obj(*t);

	if (!t)
		return -ENOMEM;
	t->stats = kzalloc_obj(*t->stats);
	if (!t->stats) {
		kfree(t);
		return -ENOMEM;
	}
	strscpy(t->name, name);
	list_add_tail(&t->node, &tallies);
	return 0;
}

static int tally_hit(struct tally *t)
{
	if (!t->stats) {
		t->stats = kzalloc_obj(*t->stats);
		if (!t->stats)
			return -ENOMEM;
	}
	if (!t->stats->hits)
		t->stats->first_ns = ktime_get_ns();
	t->stats->last_ns = ktime_get_ns();
	t->stats->hits++;
	return 0;
}

static void tally_reset(struct tally *t)
{
#ifdef FIXED
	if (t->stats)
		memset(t->stats, 0, sizeof(*t->stats));
#else
	kfree(t->stats);
	t->stats = NULL;
#endif
}

static ssize_t cmd_write(struct file *file, const char __user *ubuf,
			 size_t len, loff_t *ppos)
{
	char buf[32], op[8], name[16];
	struct tally *t;
	int ret = 0;

	if (len >= sizeof(buf))
		return -EINVAL;
	if (copy_from_user(buf, ubuf, len))
		return -EFAULT;
	buf[len] = '\0';
	if (sscanf(buf, "%7s %15s", op, name) != 2)
		return -EINVAL;

	mutex_lock(&tally_lock);
	t = tally_find(name);
	if (!strcmp(op, "add"))
		ret = t ? -EEXIST : tally_add(name);
	else if (!t)
		ret = -ENOENT;
	else if (!strcmp(op, "hit"))
		ret = tally_hit(t);
	else if (!strcmp(op, "reset"))
		tally_reset(t);
	else
		ret = -EINVAL;
	mutex_unlock(&tally_lock);
	return ret ? ret : len;
}

static const struct file_operations cmd_fops = {
	.owner = THIS_MODULE,
	.write = cmd_write,
};

static void tally_line(struct seq_file *m, const struct tally *t)
{
	seq_printf(m, "%s %llu\n", t->name, t->stats->hits);
}

static int show_show(struct seq_file *m, void *unused)
{
	struct tally *t;

	mutex_lock(&tally_lock);
	list_for_each_entry(t, &tallies, node)
		tally_line(m, t);
	mutex_unlock(&tally_lock);
	return 0;
}
DEFINE_SHOW_ATTRIBUTE(show);

static int __init tally_init(void)
{
	dir = debugfs_create_dir("tally", NULL);
	debugfs_create_file("cmd", 0200, dir, NULL, &cmd_fops);
	debugfs_create_file("show", 0400, dir, NULL, &show_fops);
	return 0;
}

static void __exit tally_exit(void)
{
	struct tally *t, *n;

	debugfs_remove_recursive(dir);
	list_for_each_entry_safe(t, n, &tallies, node) {
		kfree(t->stats);
		kfree(t);
	}
}

module_init(tally_init);
module_exit(tally_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch26 oops case");
