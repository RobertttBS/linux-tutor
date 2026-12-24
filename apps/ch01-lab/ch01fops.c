// SPDX-License-Identifier: GPL-2.0
/* 打開幾個檔案，印出每個 struct file 的 f_op 和讀取函式指到哪裡。 */
#include <linux/module.h>
#include <linux/fs.h>

static const char * const paths[] = {
	"/init", "/proc/version", "/dev/zero", "/proc/uptime",
};

static int __init ch01fops_init(void)
{
	int i;

	for (i = 0; i < ARRAY_SIZE(paths); i++) {
		struct file *f = filp_open(paths[i], O_RDONLY, 0);

		if (IS_ERR(f)) {
			pr_info("ch01 %s: error %ld\n", paths[i], PTR_ERR(f));
			continue;
		}
		pr_info("ch01 %-14s f_op=%ps read=%ps read_iter=%ps\n", paths[i],
			f->f_op, f->f_op->read, f->f_op->read_iter);
		{
			char buf[4];
			loff_t pos = 0;

			pr_info("ch01 %-14s kernel_read=%zd\n", paths[i],
				kernel_read(f, buf, sizeof(buf), &pos));
		}
		filp_close(f, NULL);
	}
	return 0;
}

static void __exit ch01fops_exit(void)
{
}

module_init(ch01fops_init);
module_exit(ch01fops_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch01: where f_op points");
