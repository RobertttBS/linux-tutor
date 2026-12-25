// SPDX-License-Identifier: GPL-2.0
/*
 * Ch26 案例四（ftrace）。/sys/kernel/debug/batch/ 底下：
 *   req   寫入 "<op> <len>"，op 是 w（一般寫入）或 s（同步寫入）
 *   stats 累計數字
 * make FIX=y 編出修好的版本。
 */
#include <linux/module.h>
#include <linux/debugfs.h>
#include <linux/seq_file.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/mutex.h>

#define BUF_SIZE 192

static DEFINE_MUTEX(batch_lock);
static unsigned long reqs, sync_reqs, flushes, outstanding;
static struct dentry *dir;

static inline bool op_is_sync(char op)
{
	return op == 's';
}

static noinline void *batch_get(void)
{
	void *buf = kmalloc(BUF_SIZE, GFP_KERNEL);

	if (buf)
		outstanding++;
	return buf;
}

static noinline void batch_put(void *buf)
{
	outstanding--;
	kfree(buf);
}

static noinline void batch_fill(void *buf, unsigned int len)
{
	memset(buf, 0xab, len);
}

/* 實際的系統在這裡等裝置，很慢 */
static noinline void batch_flush(void)
{
	flushes++;
}

static noinline void batch_commit(bool sync)
{
	if (sync)
		batch_flush();
}

static noinline int batch_handle(char op, unsigned int len)
{
	void *buf = batch_get();

	if (!buf)
		return -ENOMEM;
	reqs++;
	if (op_is_sync(op))
		sync_reqs++;
#ifdef FIXED
	if (!len) {
		batch_put(buf);
		return 0;
	}
	batch_fill(buf, len);
	batch_commit(op_is_sync(op));
#else
	if (!len)
		return 0;
	batch_fill(buf, len);
	batch_commit(op_is_sync(op));
	if (op_is_sync(op))
		batch_flush();
#endif
	batch_put(buf);
	return 0;
}

static ssize_t req_write(struct file *file, const char __user *ubuf,
			 size_t len, loff_t *ppos)
{
	char buf[16], op;
	unsigned int n;
	int ret;

	if (len >= sizeof(buf))
		return -EINVAL;
	if (copy_from_user(buf, ubuf, len))
		return -EFAULT;
	buf[len] = '\0';
	if (sscanf(buf, "%c %u", &op, &n) != 2 || n > BUF_SIZE)
		return -EINVAL;

	mutex_lock(&batch_lock);
	ret = batch_handle(op, n);
	mutex_unlock(&batch_lock);
	return ret ? ret : len;
}

static const struct file_operations req_fops = {
	.owner = THIS_MODULE,
	.write = req_write,
};

static int stats_show(struct seq_file *m, void *unused)
{
	seq_printf(m, "reqs=%lu sync=%lu flushes=%lu outstanding=%lu\n",
		   reqs, sync_reqs, flushes, outstanding);
	return 0;
}
DEFINE_SHOW_ATTRIBUTE(stats);

static int __init batch_init(void)
{
	dir = debugfs_create_dir("batch", NULL);
	debugfs_create_file("req", 0200, dir, NULL, &req_fops);
	debugfs_create_file("stats", 0400, dir, NULL, &stats_fops);
	return 0;
}

static void __exit batch_exit(void)
{
	debugfs_remove_recursive(dir);
}

module_init(batch_init);
module_exit(batch_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch26 ftrace case");
