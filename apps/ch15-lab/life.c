// SPDX-License-Identifier: GPL-2.0
/* 引用計數：unregister 之後，只要還有人拿著引用，物件就不釋放 */
#include <linux/module.h>
#include <linux/device.h>
#include <linux/slab.h>
#include <linux/cleanup.h>

static struct device *dev;

/* __free 的清除順序：跟宣告順序相反 */
static void drop(const char *p)
{
	pr_info("ch15 scope cleanup %s\n", p);
}
DEFINE_FREE(drop, const char *, if (_T) drop(_T))

static const char *scope_demo(int err)
{
	const char *a __free(drop) = "a";
	const char *b __free(drop) = "b";

	if (err) {
		pr_info("ch15 scope error return\n");
		return NULL;
	}
	pr_info("ch15 scope success return, keep b\n");
	return_ptr(b);
}

static void life_release(struct device *d)
{
	pr_info("ch15 life release runs\n");
	kfree(d);
}

#define SHOW(what) pr_info("ch15 life %-24s ref=%u registered=%d\n", what, \
	kref_read(&dev->kobj.kref), device_is_registered(dev))

static int __init life_init(void)
{
	int ret;

	scope_demo(1);
	scope_demo(0);

	dev = kzalloc(sizeof(*dev), GFP_KERNEL);
	if (!dev)
		return -ENOMEM;
	device_initialize(dev);
	dev->release = life_release;
	SHOW("device_initialize");
	ret = dev_set_name(dev, "tutor-life");
	if (!ret)
		ret = device_add(dev);
	if (ret) {
		put_device(dev);	/* 初始化之後只能用 put_device，不能 kfree */
		return ret;
	}
	SHOW("device_add");
	get_device(dev);		/* 假裝某個使用者拿著它 */
	SHOW("get_device");
	device_unregister(dev);
	SHOW("device_unregister");
	pr_info("ch15 life last put_device\n");
	put_device(dev);
	pr_info("ch15 life after last put\n");
	return 0;
}

static void __exit life_exit(void)
{
}

module_init(life_init);
module_exit(life_exit);
MODULE_LICENSE("GPL");
