// SPDX-License-Identifier: GPL-2.0
/* 消費者：依賴 sup。印出每個 devm action 的登記與釋放順序。 */
#include <linux/module.h>
#include <linux/platform_device.h>
#include <linux/of.h>
#include <linux/of_platform.h>
#include <linux/slab.h>

static int fail;	/* fail=N：第 N 步完成後讓 probe 回傳 -EINVAL */
module_param(fail, int, 0444);

static void con_release(void *data)
{
	pr_info("ch15 con release step %ld\n", (long)data);
}

static int con_step(struct device *dev, long n)
{
	int ret = devm_add_action_or_reset(dev, con_release, (void *)n);

	if (ret)
		return ret;
	pr_info("ch15 con got step %ld\n", n);
	if (fail == n) {
		pr_info("ch15 con fail after step %ld\n", n);
		return -EINVAL;
	}
	return 0;
}

/* 找供應者。還沒設 drvdata 就要求稍後重試。
 * 教學簡化：drvdata 非 NULL 不等於供應者已 bind 完成。
 */
static int con_get_supplier(struct device *dev)
{
	struct device_node *np __free(device_node) =
		of_parse_phandle(dev->of_node, "resets", 0);
	struct platform_device *sup;
	int *magic;

	if (!np)
		return -EINVAL;
	sup = of_find_device_by_node(np);	/* 拿一個引用 */
	if (!sup)
		return -EPROBE_DEFER;
	magic = platform_get_drvdata(sup);
	put_device(&sup->dev);
	if (!magic)
		return dev_err_probe(dev, -EPROBE_DEFER, "supplier has no drvdata\n");
	pr_info("ch15 con sees supplier magic=%d\n", *magic);
	return 0;
}

static int con_probe(struct platform_device *pdev)
{
	struct device *dev = &pdev->dev;
	int ret;

	pr_info("ch15 con probe enter\n");
	ret = con_step(dev, 1);
	if (ret)
		return ret;
	ret = con_get_supplier(dev);
	if (ret) {
		pr_info("ch15 con probe returns %d\n", ret);
		return ret;
	}
	ret = con_step(dev, 2);
	if (ret)
		return ret;
	ret = con_step(dev, 3);
	if (ret)
		return ret;
	pr_info("ch15 con probe done\n");
	return 0;
}

static void con_remove(struct platform_device *pdev)
{
	pr_info("ch15 con remove\n");
}

static const struct of_device_id con_of_match[] = {
	{ .compatible = "tutor,con" },
	{ }
};
MODULE_DEVICE_TABLE(of, con_of_match);

static struct platform_driver con_driver = {
	.probe = con_probe,
	.remove = con_remove,
	.driver = { .name = "tutor-con", .of_match_table = con_of_match },
};
module_platform_driver(con_driver);
MODULE_LICENSE("GPL");
