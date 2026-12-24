// SPDX-License-Identifier: GPL-2.0
/*
 * Ch2 lab：同一批鍵放進 rbtree、XArray、maple tree，看三棵樹的形狀。
 * 參數：n=鍵的個數，stride=相鄰兩個鍵的間距。
 */
#include <linux/module.h>
#include <linux/slab.h>
#include <linux/rbtree_augmented.h>
#include <linux/xarray.h>
#include <linux/maple_tree.h>
#include <linux/mm.h>
#include <linux/sched/mm.h>

static unsigned int n = 1024;
static unsigned long stride = 1;
module_param(n, uint, 0444);
module_param(stride, ulong, 0444);

struct item {
	unsigned long key;
	unsigned long subtree_max;	/* augmented：子樹裡最大的 key */
	struct rb_node rb;
};

#define ITEM_KEY(it) ((it)->key)
RB_DECLARE_CALLBACKS_MAX(static, max_cb, struct item, rb,
			 unsigned long, subtree_max, ITEM_KEY)

static bool item_less(struct rb_node *a, const struct rb_node *b)
{
	return rb_entry(a, struct item, rb)->key <
	       rb_entry(b, struct item, rb)->key;
}

static int depth(struct rb_node *node)
{
	if (!node)
		return 0;
	return 1 + max(depth(node->rb_left), depth(node->rb_right));
}

static unsigned long xa_count_nodes(void *entry)
{
	struct xa_node *node;
	unsigned long sum = 1;
	int i;

	if (!xa_is_node(entry))
		return 0;
	node = xa_to_node(entry);
	if (node->shift)
		for (i = 0; i < XA_CHUNK_SIZE; i++)
			sum += xa_count_nodes(rcu_dereference_raw(node->slots[i]));
	return sum;
}

static void show_vmas(void)
{
	struct mm_struct *mm = current->mm;
	struct vm_area_struct *vma;
	unsigned long addr = 0;
	int count = 0;

	VMA_ITERATOR(vmi, mm, 0);

	mmap_read_lock(mm);
	for_each_vma(vmi, vma) {
		if (count == 1)
			addr = vma->vm_start;
		count++;
	}
	vma = find_vma(mm, addr - 1);
	pr_info("ch02 vma comm=%s count=%d map_count=%d mt_height=%u\n",
		current->comm, count, mm->map_count, mt_height(&mm->mm_mt));
	if (vma)
		pr_info("ch02 vma find_vma(start-1) returns a vma above addr: %d\n",
			vma->vm_start > addr - 1);
	mmap_read_unlock(mm);
}

/* 第 2 回：兩種刪除之後 hlist_unhashed() 回什麼 */
static void show_hlist(void)
{
	struct hlist_node a, b;
	HLIST_HEAD(h);

	hlist_add_head(&a, &h);
	hlist_add_head(&b, &h);
	hlist_del(&a);
	hlist_del_init(&b);
	pr_info("ch02 hlist_unhashed: after hlist_del=%d after hlist_del_init=%d\n",
		hlist_unhashed(&a), hlist_unhashed(&b));
}

static int __init lab_init(void)
{
	struct rb_root_cached root = RB_ROOT_CACHED;
	struct maple_tree mt;
	DEFINE_XARRAY(xa);
	struct item *items, *top, *first;
	unsigned long i;
	int ret = -ENOMEM;

	if (!n)
		return -EINVAL;
	items = kvcalloc(n, sizeof(*items), GFP_KERNEL);
	if (!items)
		return -ENOMEM;
	mt_init_flags(&mt, MT_FLAGS_ALLOC_RANGE);

	for (i = 0; i < n; i++) {
		items[i].key = i * stride;
		/* 插入前，摘要值只描述自己 */
		items[i].subtree_max = items[i].key;
		rb_add_augmented_cached(&items[i].rb, &root, item_less, &max_cb);
		if (xa_err(xa_store(&xa, items[i].key, &items[i], GFP_KERNEL)))
			goto out;
		if (mtree_store_range(&mt, items[i].key, items[i].key,
				      &items[i], GFP_KERNEL))
			goto out;
	}

	pr_info("ch02 lab n=%u stride=%lu\n", n, stride);
	pr_info("ch02 sizeof rb_node=%zu rb_node_linked=%zu xa_node=%zu maple_node=%zu\n",
		sizeof(struct rb_node), sizeof(struct rb_node_linked),
		sizeof(struct xa_node), sizeof(struct maple_node));
	top = rb_entry(root.rb_root.rb_node, struct item, rb);
	first = rb_entry(rb_first_cached(&root), struct item, rb);
	pr_info("ch02 rbtree depth=%d root_key=%lu leftmost_key=%lu root_subtree_max=%lu\n",
		depth(root.rb_root.rb_node), top->key, first->key,
		top->subtree_max);
	pr_info("ch02 rbtree root parent_color=%lu\n", top->rb.__rb_parent_color);
	{
		void *head = rcu_dereference_raw(xa.xa_head);

		pr_info("ch02 xarray head_is_node=%d levels=%d nodes=%lu\n",
			xa_is_node(head),
			xa_is_node(head) ?
				xa_to_node(head)->shift / XA_CHUNK_SHIFT + 1 : 0,
			xa_count_nodes(head));
	}
	pr_info("ch02 maple height=%u\n", mt_height(&mt));
	show_vmas();
	show_hlist();
	ret = 0;
out:
	mtree_destroy(&mt);
	xa_destroy(&xa);
	kvfree(items);
	return ret;
}
module_init(lab_init);

static void __exit lab_exit(void) { }
module_exit(lab_exit);
MODULE_LICENSE("GPL");
