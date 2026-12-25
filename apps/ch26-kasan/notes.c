// SPDX-License-Identifier: GPL-2.0
/*
 * Ch26 案例二（KASAN）。/sys/kernel/debug/notes/ 底下：
 *   cmd  寫入 "add <name> <text>" | "open <name>" | "del <name>"
 *   last 顯示最後一次 open 的筆記
 * make FIX=y 編出修好的版本。
 */
#include <linux/module.h>
#include <linux/debugfs.h>
#include <linux/seq_file.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/list.h>
#include <linux/mutex.h>

struct note {
	struct list_head node;
	char *text;
	unsigned int opens;
	char name[16];
};

static LIST_HEAD(notes);
static DEFINE_MUTEX(notes_lock);
static struct note *last;	/* 最後一次 open 的筆記 */
static struct dentry *dir;

static struct note *note_find(const char *name)
{
	struct note *n;

	list_for_each_entry(n, &notes, node)
		if (!strcmp(n->name, name))
			return n;
	return NULL;
}

static noinline int note_add(const char *name, const char *text)
{
	size_t len = strlen(text);
	struct note *n = kzalloc_obj(*n);

	if (!n)
		return -ENOMEM;
#ifdef FIXED
	n->text = kmalloc(len + 1, GFP_KERNEL);
#else
	n->text = kmalloc(len, GFP_KERNEL);
#endif
	if (!n->text) {
		kfree(n);
		return -ENOMEM;
	}
	memcpy(n->text, text, len + 1);
	strscpy(n->name, name);
	list_add_tail(&n->node, &notes);
	return 0;
}

static noinline void note_del(struct note *n)
{
	list_del(&n->node);
#ifdef FIXED
	if (last == n)
		last = NULL;
#endif
	kfree(n->text);
	kfree(n);
}

static ssize_t cmd_write(struct file *file, const char __user *ubuf,
			 size_t len, loff_t *ppos)
{
	char buf[96], op[8], name[16], text[64] = "";
	struct note *n;
	int ret = 0;

	if (len >= sizeof(buf))
		return -EINVAL;
	if (copy_from_user(buf, ubuf, len))
		return -EFAULT;
	buf[len] = '\0';
	if (sscanf(buf, "%7s %15s %63s", op, name, text) < 2)
		return -EINVAL;

	mutex_lock(&notes_lock);
	n = note_find(name);
	if (!strcmp(op, "add"))
		ret = n ? -EEXIST : note_add(name, text);
	else if (!n)
		ret = -ENOENT;
	else if (!strcmp(op, "open")) {
		n->opens++;
		last = n;
	} else if (!strcmp(op, "del"))
		note_del(n);
	else
		ret = -EINVAL;
	mutex_unlock(&notes_lock);
	return ret ? ret : len;
}

static const struct file_operations cmd_fops = {
	.owner = THIS_MODULE,
	.write = cmd_write,
};

static int last_show(struct seq_file *m, void *unused)
{
	mutex_lock(&notes_lock);
	if (last)
		seq_printf(m, "opens=%u name=%s text=%s\n",
			   last->opens, last->name, last->text);
	else
		seq_puts(m, "(none)\n");
	mutex_unlock(&notes_lock);
	return 0;
}
DEFINE_SHOW_ATTRIBUTE(last);

static int __init notes_init(void)
{
	dir = debugfs_create_dir("notes", NULL);
	debugfs_create_file("cmd", 0200, dir, NULL, &cmd_fops);
	debugfs_create_file("last", 0400, dir, NULL, &last_fops);
	return 0;
}

static void __exit notes_exit(void)
{
	struct note *n, *tmp;

	debugfs_remove_recursive(dir);
	list_for_each_entry_safe(n, tmp, &notes, node)
		note_del(n);
}

module_init(notes_init);
module_exit(notes_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch26 KASAN case");
