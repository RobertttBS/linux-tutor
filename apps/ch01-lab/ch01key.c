// SPDX-License-Identifier: GPL-2.0
/* 打開一個 static key，比對函式裡哪一條指令被改寫。 */
#include <linux/module.h>
#include <linux/jump_label.h>

#define WORDS 16

static DEFINE_STATIC_KEY_FALSE(demo_key);
static DEFINE_STATIC_KEY_FALSE(count_key);

static noinline int demo(int x)
{
	if (static_branch_unlikely(&demo_key))
		return x * 3 + 1;
	return x;
}

static int __init ch01key_init(void)
{
	const u32 *text = (const u32 *)demo;
	u32 before[WORDS];
	int i, x = 5;

	OPTIMIZER_HIDE_VAR(x);
	memcpy(before, text, sizeof(before));
	pr_info("ch01 key off: demo(5)=%d\n", demo(x));

	static_branch_enable(&demo_key);

	pr_info("ch01 key on:  demo(5)=%d\n", demo(x));
	for (i = 0; i < WORDS; i++)
		if (before[i] != text[i])
			pr_info("ch01 demo+0x%02x: %08x -> %08x\n", i * 4, before[i], text[i]);

	static_branch_inc(&count_key);
	static_branch_inc(&count_key);
	static_branch_dec(&count_key);
	pr_info("ch01 inc inc dec: count=%d\n", static_key_count(&count_key.key));
	static_branch_dec(&count_key);
	static_branch_enable(&count_key);
	static_branch_enable(&count_key);
	static_branch_disable(&count_key);
	pr_info("ch01 enable enable disable: count=%d\n",
		static_key_count(&count_key.key));
	return 0;
}

static void __exit ch01key_exit(void)
{
}

module_init(ch01key_init);
module_exit(ch01key_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch01: static key patching");
