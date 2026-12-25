// SPDX-License-Identifier: GPL-2.0
// kprobe 掛在 tcp_v4_rcv：看交給 TCP 的 skb，資料放在哪裡。rmmod 時印出統計。
#include <linux/kprobes.h>
#include <linux/module.h>
#include <linux/skbuff.h>

static atomic_t total, merged, with_list;
static unsigned int max_len, max_frags, max_list;

static int pre(struct kprobe *p, struct pt_regs *regs)
{
	struct sk_buff *skb = (struct sk_buff *)regs->regs[0];
	struct sk_buff *s;
	unsigned int n = 0;

	atomic_inc(&total);
	if (skb->len <= 1500)
		return 0;
	atomic_inc(&merged);
	skb_walk_frags(skb, s)
		n++;
	if (n)
		atomic_inc(&with_list);
	/* 只在單一 CPU 收這條連線時準確 */
	max_len = max(max_len, skb->len);
	max_frags = max_t(unsigned int, max_frags, skb_shinfo(skb)->nr_frags);
	max_list = max(max_list, n);
	return 0;
}

static struct kprobe kp = {
	.symbol_name = "tcp_v4_rcv",
	.pre_handler = pre,
};

static int __init grostat_init(void)
{
	return register_kprobe(&kp);
}

static void __exit grostat_exit(void)
{
	unregister_kprobe(&kp);
	pr_info("grostat tcp_v4_rcv=%d merged=%d with_frag_list=%d max_len=%u max_nr_frags=%u max_frag_list=%u\n",
		atomic_read(&total), atomic_read(&merged), atomic_read(&with_list),
		max_len, max_frags, max_list);
}

module_init(grostat_init);
module_exit(grostat_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor Ch18: what GRO hands to TCP");
