// SPDX-License-Identifier: GPL-2.0
// 不需要網卡：自己組一個 skb，看 frags、clone、pskb_may_pull、copy 各改了哪些欄位。
#include <linux/module.h>
#include <linux/skbuff.h>

static int pull = 200;		/* 要求線性區至少有幾個位元組 */
module_param(pull, int, 0444);
static int release;		/* 1：clone 前先宣告「我之後只碰 payload」 */
module_param(release, int, 0444);

static void show(const char *who, struct sk_buff *skb, struct page *page)
{
	pr_info("skbdemo %-8s len=%-4u headlen=%-3u data_len=%-4u nr_frags=%u cloned=%u dataref=0x%x page_ref=%d\n",
		who, skb->len, skb_headlen(skb), skb->data_len,
		skb_shinfo(skb)->nr_frags, skb->cloned,
		atomic_read(&skb_shinfo(skb)->dataref), page_ref_count(page));
}

static int __init skbdemo_init(void)
{
	struct sk_buff *skb, *clone, *copy;
	struct page *page;
	unsigned char *head;
	int ret;

	skb = alloc_skb(256, GFP_KERNEL);
	page = alloc_page(GFP_KERNEL);
	if (!skb || !page)
		goto nomem;
	memset(page_address(page), 'p', PAGE_SIZE);

	skb_reserve(skb, 64);			/* 留 headroom */
	memset(skb_put(skb, 100), 'h', 100);	/* 線性區 100 B */
	get_page(page);				/* skb 拿走一份 reference */
	skb_add_rx_frag(skb, 0, page, 0, 1000, PAGE_SIZE);
	show("build", skb, page);

	if (release)
		__skb_header_release(skb);
	clone = skb_clone(skb, GFP_KERNEL);
	if (!clone)
		goto nomem;
	pr_info("skbdemo clone    same_head=%d same_data=%d header_cloned(clone)=%d\n",
		clone->head == skb->head, clone->data == skb->data,
		!!skb_header_cloned(clone));
	show("orig", skb, page);
	show("clone", clone, page);

	head = clone->head;
	ret = skb_cow_head(clone, 32);
	pr_info("skbdemo cow_head ret=%d new_head=%d\n", ret, clone->head != head);

	head = clone->head;
	ret = pskb_may_pull(clone, pull);
	pr_info("skbdemo may_pull(%d) ok=%d new_head=%d\n", pull, ret, clone->head != head);
	show("clone", clone, page);
	show("orig", skb, page);

	copy = skb_copy(skb, GFP_KERNEL);
	if (copy) {
		show("copy", copy, page);
		kfree_skb(copy);
	}
	kfree_skb(clone);
	kfree_skb(skb);
	pr_info("skbdemo after free page_ref=%d\n", page_ref_count(page));
	put_page(page);
	return 0;
nomem:
	kfree_skb(skb);
	if (page)
		put_page(page);
	return -ENOMEM;
}

static void __exit skbdemo_exit(void)
{
}

module_init(skbdemo_init);
module_exit(skbdemo_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor Ch18: sk_buff clone and pull");
