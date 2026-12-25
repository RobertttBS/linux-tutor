// SPDX-License-Identifier: GPL-2.0
/* 供應者：probe 成功後，消費者才拿得到它的 drvdata */
#include <linux/module.h>
#include <linux/platform_device.h>
#include <linux/of.h>
#include <linux/delay.h>

static int magic = 42;

/* /sys/bus/platform/devices/tutor-sup/slow：讀它要花 2 秒 */
static ssize_t slow_show(struct device *dev, struct device_attribute *attr, char *buf)
{
	pr_info("ch15 sup slow_show begin\n");
	msleep(2000);
	pr_info("ch15 sup slow_show end\n");
	return sysfs_emit(buf, "%d\n", magic);
}
static DEVICE_ATTR_RO(slow);

static struct attribute *sup_attrs[] = { &dev_attr_slow.attr, NULL };
ATTRIBUTE_GROUPS(sup);

static int sup_probe(struct platform_device *pdev)
{
	platform_set_drvdata(pdev, &magic);
	pr_info("ch15 sup probe %s\n", dev_name(&pdev->dev));
	return 0;
}

static void sup_remove(struct platform_device *pdev)
{
	pr_info("ch15 sup remove\n");
}

static const struct of_device_id sup_of_match[] = {
	{ .compatible = "tutor,sup" },
	{ }
};
MODULE_DEVICE_TABLE(of, sup_of_match);

static struct platform_driver sup_driver = {
	.probe = sup_probe,
	.remove = sup_remove,
	.driver = {
		.name = "tutor-sup",
		.of_match_table = sup_of_match,
		.dev_groups = sup_groups,	/* core 在 bind 時建立、unbind 時移除 */
	},
};
module_platform_driver(sup_driver);
MODULE_LICENSE("GPL");
