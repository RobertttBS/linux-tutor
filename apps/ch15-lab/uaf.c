// SPDX-License-Identifier: GPL-2.0
/* devm 記憶體在 unbind 時釋放；排好的 delayed work 沒取消就會踩到它。fixed=1 修好。 */
#include <linux/module.h>
#include <linux/platform_device.h>
#include <linux/devm-helpers.h>
#include <linux/delay.h>

static int fixed;
module_param(fixed, int, 0444);

struct uaf_priv {
	struct delayed_work poll;
	int count;
};

static void uaf_poll(struct work_struct *work)
{
	struct uaf_priv *priv = container_of(to_delayed_work(work), struct uaf_priv, poll);

	pr_info("ch15 uaf poll count=%d\n", ++priv->count);
}

static int uaf_probe(struct platform_device *pdev)
{
	struct uaf_priv *priv = devm_kzalloc(&pdev->dev, sizeof(*priv), GFP_KERNEL);
	int ret;

	if (!priv)
		return -ENOMEM;
	if (fixed) {
		ret = devm_delayed_work_autocancel(&pdev->dev, &priv->poll, uaf_poll);
		if (ret)
			return ret;
	} else {
		INIT_DELAYED_WORK(&priv->poll, uaf_poll);
	}
	schedule_delayed_work(&priv->poll, msecs_to_jiffies(500));
	return 0;
}

static struct platform_driver uaf_driver = {
	.probe = uaf_probe,
	.driver = { .name = "tutor-uaf" },	/* 沒有 device tree，用名字 match */
};

static int __init uaf_init(void)
{
	struct platform_device *pdev;
	int ret = platform_driver_register(&uaf_driver);

	if (ret)
		return ret;
	pdev = platform_device_register_simple("tutor-uaf", -1, NULL, 0);
	if (IS_ERR(pdev)) {
		platform_driver_unregister(&uaf_driver);
		return PTR_ERR(pdev);
	}
	pr_info("ch15 uaf unregister device (fixed=%d)\n", fixed);
	platform_device_unregister(pdev);	/* unbind：devm 釋放 priv */
	msleep(1000);
	pr_info("ch15 uaf done\n");
	return 0;
}

static void __exit uaf_exit(void)
{
	platform_driver_unregister(&uaf_driver);
}

module_init(uaf_init);
module_exit(uaf_exit);
MODULE_LICENSE("GPL");
