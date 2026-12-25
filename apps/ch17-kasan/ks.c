// SPDX-License-Identifier: GPL-2.0
/* Ch17：KASAN 與 KFENCE（build B2）。scenario=shadow | uaf | twice | kfence */
#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/slab.h>
#include <linux/delay.h>
#include <linux/kfence.h>
#include <linux/sizes.h>

static char *scenario = "shadow";
module_param(scenario, charp, 0444);

/* 直接讀 shadow：(addr >> 3) + CONFIG_KASAN_SHADOW_OFFSET */
static __no_sanitize_address u8 shadow_of(const void *p)
{
#ifdef CONFIG_KASAN
	return *(u8 *)(((unsigned long)p >> 3) + CONFIG_KASAN_SHADOW_OFFSET);
#else
	return 0;	/* 沒開 KASAN 就沒有 shadow */
#endif
}

static void dump_shadow(const char *when, const char *p)
{
	char line[128];
	int i, n = 0;

	for (i = -8; i < 136; i += 8)
		n += scnprintf(line + n, sizeof(line) - n, "%02x ", shadow_of(p + i));
	pr_info("ch17 shadow %-6s [-8..135]: %s\n", when, line);
}

static noinline void poke(char *p, int i)
{
	WRITE_ONCE(p[i], 1);
}

static noinline char peek(char *p)
{
	return READ_ONCE(p[0]);
}

static void shadow_demo(void)
{
	char *p = kmalloc(100, GFP_KERNEL);

	dump_shadow("alloc", p);
	poke(p, 99);
	pr_info("ch17 wrote p[99]\n");
	poke(p, 100);
	pr_info("ch17 wrote p[100]\n");
	kfree(p);
	dump_shadow("freed", p);
}

static void uaf_demo(int times)
{
	char *p = kmalloc(100, GFP_KERNEL), *q;
	int i;

	kfree(p);
	q = kmalloc(100, GFP_KERNEL);
	pr_info("ch17 same address after free+alloc: %d\n", p == q);
	for (i = 0; i < times; i++) {
		peek(p);
		pr_info("ch17 read after free done (%d)\n", i + 1);
	}
	kfree(q);
}

/* 一直配置，直到拿到 KFENCE pool 裡的物件，再寫出界一個位元組 */
static void kfence_demo(void)
{
	int tries, got = 0;

	for (tries = 0; tries < 3000 && got < 4; tries++) {
		char *p = kmalloc(100, GFP_KERNEL);

		if (is_kfence_address(p)) {
			got++;
			pr_info("ch17 kfence object #%d after %d tries, offset in page=%lu\n",
				got, tries, offset_in_page(p));
			/* 物件靠右放時 p+128 是下一頁；靠左放時還在同一頁 */
			poke(p, 128);
		}
		kfree(p);
		usleep_range(1000, 2000);
	}
	pr_info("ch17 kfence done got=%d\n", got);
}

static int __init ks_init(void)
{
	pr_info("ch17 scenario=%s\n", scenario);
	if (!strcmp(scenario, "shadow"))
		shadow_demo();
	else if (!strcmp(scenario, "uaf"))
		uaf_demo(1);
	else if (!strcmp(scenario, "twice"))
		uaf_demo(2);
	else if (!strcmp(scenario, "kfence"))
		kfence_demo();
	return 0;
}

static void __exit ks_exit(void)
{
}

module_init(ks_init);
module_exit(ks_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch17 KASAN/KFENCE demo");
