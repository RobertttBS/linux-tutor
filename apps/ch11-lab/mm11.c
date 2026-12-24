// SPDX-License-Identifier: GPL-2.0
// Ch11 實驗：insmod mm11.ko mode=<zones|buddy|pcp|reserve|slub|api|atomic_sleep|reclaim_loop|uaf>
#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/mm.h>
#include <linux/mmzone.h>
#include <linux/gfp.h>
#include <linux/slab.h>
#include <linux/vmalloc.h>
#include <linux/sched/mm.h>
#include <linux/vmstat.h>

static char *mode = "zones";
module_param(mode, charp, 0);
static int nopcp;
module_param(nopcp, int, 0);

static struct zone *first_zone(void)
{
	pg_data_t *pgdat = NODE_DATA(0);
	int i;

	for (i = 0; i < MAX_NR_ZONES; i++)
		if (managed_zone(&pgdat->node_zones[i]))
			return &pgdat->node_zones[i];
	return NULL;
}

static void zones(void)
{
	pg_data_t *pgdat = NODE_DATA(0);
	int i;

	pr_info("ch11 sizeof(struct page)=%zu sizeof(struct folio)=%zu MAX_PAGE_ORDER=%d pageblock_order=%d\n",
		sizeof(struct page), sizeof(struct folio), MAX_PAGE_ORDER, pageblock_order);
	for (i = 0; i < MAX_NR_ZONES; i++) {
		struct zone *z = &pgdat->node_zones[i];

		pr_info("ch11 zone[%d] %s start_pfn=0x%lx managed=%lu min=%lu low=%lu high=%lu\n",
			i, z->name, z->zone_start_pfn, zone_managed_pages(z),
			min_wmark_pages(z), low_wmark_pages(z), high_wmark_pages(z));
	}
}

/* ---------- buddy：看 free_area 的格數怎麼變 ---------- */
static void snap(struct zone *z, unsigned long *n)
{
	int o;

	for (o = 0; o < NR_PAGE_ORDERS; o++)
		n[o] = z->free_area[o].nr_free;
}

static void delta(const char *what, unsigned long *a, unsigned long *b)
{
	char buf[160];
	int o, len = 0;

	for (o = 0; o < NR_PAGE_ORDERS; o++)
		if (a[o] != b[o])
			len += scnprintf(buf + len, sizeof(buf) - len, " order%d:%+ld", o, (long)(b[o] - a[o]));
	pr_info("ch11 %s:%s\n", what, len ? buf : " (no change)");
}

static void buddy(void)
{
	unsigned long a[NR_PAGE_ORDERS], b[NR_PAGE_ORDERS], c[NR_PAGE_ORDERS];
	static struct page *held[512];
	struct page *p = NULL;
	struct zone *z = first_zone();
	unsigned long flags;
	int i, o, n = 0, split = 0;

	local_irq_save(flags);
	while (n < 512 && !split) {
		snap(z, a);
		p = alloc_pages(GFP_NOWAIT, 4);
		if (!p)
			break;
		held[n++] = p;
		snap(z, b);
		for (o = 7; o < NR_PAGE_ORDERS; o++)
			if (b[o] < a[o])
				split = 1;
	}
	if (p && split) {
		__free_pages(p, 4);
		n--;
		snap(z, c);
	}
	local_irq_restore(flags);

	pr_info("ch11 order-4 allocations before one had to split an order>=7 block: %d\n", n);
	if (split) {
		pr_info("ch11 pfn=0x%lx aligned_to_16=%d\n", page_to_pfn(p), !(page_to_pfn(p) & 15));
		delta("alloc order4", a, b);
		delta("free  order4", b, c);
	}
	for (i = 0; i < n; i++)
		__free_pages(held[i], 4);
}

/* ---------- pcp：一次補一批 ---------- */
static void pcp(void)
{
	struct zone *z = first_zone();
	static struct page *held[2000];
	struct per_cpu_pages *p;
	unsigned long flags;
	int i, n, before, after, refills = 0;

	local_irq_save(flags);
	p = this_cpu_ptr(z->per_cpu_pageset);
	pr_info("ch11 pcp batch=%d high_min=%d high_max=%d high=%d count=%d\n",
		p->batch, p->high_min, p->high_max, p->high, p->count);
	for (n = 0; n < 2000 && refills < 4; n++) {
		before = p->count;
		held[n] = alloc_page(GFP_NOWAIT);
		after = p->count;
		if (!held[n])
			break;
		if (after >= before) {
			pr_info("ch11 alloc #%d refilled: count %d -> %d\n", n, before, after);
			refills++;
		}
	}
	before = p->count;
	for (i = 0; i < n; i++)
		__free_page(held[i]);
	pr_info("ch11 freed %d pages: count %d -> %d (high=%d)\n", n, before, p->count, p->high);
	local_irq_restore(flags);
}

/* ---------- reserve：誰能用到多深的保留量 ---------- */
static unsigned long drain_with(struct list_head *list, gfp_t gfp)
{
	unsigned long n = 0;
	struct page *p;

	while ((p = alloc_page(gfp | __GFP_NOWARN))) {
		list_add(&p->lru, list);
		n++;
	}
	return n;
}

static void reserve(void)
{
	struct zone *z = first_zone();
	unsigned long min = min_wmark_pages(z), m1, m2, n1, n2, f1, f2, c1, c2;
	struct page *p, *tmp;
	struct per_cpu_pages *pcp = per_cpu_ptr(z->per_cpu_pageset, 0);
	int high_min = pcp->high_min, high_max = pcp->high_max;
	LIST_HEAD(list);

	/* 只給實驗用：讓 CPU0 的 pcp 一次只向 buddy 拿 1 頁（需 SMP=1） */
	if (nopcp)
		pcp->high_min = pcp->high_max = 0;
	pr_info("ch11 min=%lu free=%lu free_cma=%lu\n", min,
		zone_page_state(z, NR_FREE_PAGES), zone_page_state(z, NR_FREE_CMA_PAGES));
	n1 = drain_with(&list, GFP_NOWAIT);
	f1 = zone_page_state_snapshot(z, NR_FREE_PAGES);
	c1 = zone_page_state_snapshot(z, NR_FREE_CMA_PAGES);
	m1 = min_wmark_pages(z);
	n2 = drain_with(&list, GFP_ATOMIC);
	f2 = zone_page_state_snapshot(z, NR_FREE_PAGES);
	c2 = zone_page_state_snapshot(z, NR_FREE_CMA_PAGES);
	m2 = min_wmark_pages(z);
	pcp->high_min = high_min;
	pcp->high_max = high_max;
	list_for_each_entry_safe(p, tmp, &list, lru) {
		list_del(&p->lru);
		__free_page(p);
	}
	pr_info("ch11 GFP_NOWAIT got %lu pages, stopped at free-cma=%lu (min now %lu, %lu%%)\n",
		n1, f1 - c1, m1, (f1 - c1) * 100 / m1);
	pr_info("ch11 then GFP_ATOMIC got %lu more, stopped at free-cma=%lu (min now %lu, %lu%%)\n",
		n2, f2 - c2, m2, (f2 - c2) * 100 / m2);
}

/* ---------- slub ---------- */
struct obj { char pad[256]; };
static struct kmem_cache *cache;
#define NOBJ 1000
static void *objs[NOBJ];

static void slub(void)
{
	int i, j, slabs = 0;
	void *a, *b;

	cache = kmem_cache_create("ch11_obj", sizeof(struct obj), 0, SLAB_NO_MERGE, NULL);
	if (!cache)
		return;
	a = kmem_cache_alloc(cache, GFP_KERNEL);
	kmem_cache_free(cache, a);
	b = kmem_cache_alloc(cache, GFP_KERNEL);
	pr_info("ch11 free then alloc returns the same object: %d\n", a == b);
	kmem_cache_free(cache, b);
	for (i = 0; i < NOBJ; i++)
		objs[i] = kmem_cache_alloc(cache, GFP_KERNEL);
	for (i = 0; i < NOBJ; i++) {
		for (j = 0; j < i; j++)
			if (virt_to_head_page(objs[j]) == virt_to_head_page(objs[i]))
				break;
		if (j == i)
			slabs++;
	}
	pr_info("ch11 %d objects live in %d slabs; objs[1]-objs[0]=%ld\n", NOBJ, slabs,
		(long)((char *)objs[1] - (char *)objs[0]));
}

static void slub_exit(void)
{
	int i;

	if (!cache)
		return;
	for (i = 0; i < NOBJ; i++)
		if (objs[i])
			kmem_cache_free(cache, objs[i]);
	kmem_cache_destroy(cache);
}

/* ---------- api ---------- */
static int contiguous(void *p, size_t size)
{
	unsigned long off, first = 0;

	for (off = 0; off < size; off += PAGE_SIZE) {
		unsigned long pfn = is_vmalloc_addr(p) ? vmalloc_to_pfn(p + off)
						      : page_to_pfn(virt_to_page(p + off));
		if (!off)
			first = pfn;
		else if (pfn != first + off / PAGE_SIZE)
			return 0;
	}
	return 1;
}

static void show(const char *what, void *p, size_t size)
{
	if (!p) {
		pr_info("ch11 %-18s -> NULL\n", what);
		return;
	}
	pr_info("ch11 %-18s -> vmalloc_addr=%d contiguous=%d\n", what,
		is_vmalloc_addr(p), contiguous(p, size));
	kvfree(p);
}

static void api(void)
{
	void *p;
	struct obj *o;

	p = kmalloc(100, GFP_KERNEL);
	pr_info("ch11 kmalloc(100): ksize=%zu\n", ksize(p));
	kfree(p);
	p = kmalloc(8192 + 1, GFP_KERNEL);
	pr_info("ch11 kmalloc(8193): ksize=%zu\n", ksize(p));
	kfree(p);
	o = kmalloc_obj(*o);
	pr_info("ch11 kmalloc_obj(struct obj): ksize=%zu\n", ksize(o));
	kfree(o);
	show("kmalloc(64K)", kmalloc(SZ_64K, GFP_KERNEL), SZ_64K);
	show("vmalloc(64K)", vmalloc(SZ_64K), SZ_64K);
	show("kvmalloc(64K)", kvmalloc(SZ_64K, GFP_KERNEL), SZ_64K);
	show("kmalloc(8M)", kmalloc(SZ_8M, GFP_KERNEL | __GFP_NOWARN), SZ_8M);
	show("kvmalloc(8M)", kvmalloc(SZ_8M, GFP_KERNEL), SZ_8M);
}

/* ---------- 兩種常見錯法（B2 才抓得到） ---------- */
static DEFINE_SPINLOCK(my_spin);
static DEFINE_MUTEX(my_mutex);

static void atomic_sleep(void)
{
	void *p;

	spin_lock(&my_spin);
	p = kmalloc(64, GFP_KERNEL);		/* 錯：持有 spinlock */
	spin_unlock(&my_spin);
	pr_info("ch11 GFP_KERNEL under spinlock returned %s\n", p ? "a pointer" : "NULL");
	kfree(p);
}

static void reclaim_loop(void)
{
	void *p;

	/* 路徑 A：持有 my_mutex 時配置，可能進 direct reclaim */
	mutex_lock(&my_mutex);
	p = kmalloc(64, GFP_KERNEL);
	mutex_unlock(&my_mutex);
	kfree(p);
	/* 路徑 B：模擬 shrinker：回收途中要拿 my_mutex */
	fs_reclaim_acquire(GFP_KERNEL);
	mutex_lock(&my_mutex);
	mutex_unlock(&my_mutex);
	fs_reclaim_release(GFP_KERNEL);
	pr_info("ch11 reclaim_loop done\n");
}

static void uaf(void)
{
	char *p = kmalloc(64, GFP_KERNEL);
	volatile char c;

	if (!p)
		return;
	kfree(p);
	c = p[8];				/* 錯：use-after-free */
	pr_info("ch11 uaf read done\n");
}

static int __init mm11_init(void)
{
	if (!strcmp(mode, "zones"))
		zones();
	else if (!strcmp(mode, "buddy"))
		buddy();
	else if (!strcmp(mode, "pcp"))
		pcp();
	else if (!strcmp(mode, "reserve"))
		reserve();
	else if (!strcmp(mode, "slub"))
		slub();
	else if (!strcmp(mode, "api"))
		api();
	else if (!strcmp(mode, "atomic_sleep"))
		atomic_sleep();
	else if (!strcmp(mode, "reclaim_loop"))
		reclaim_loop();
	else if (!strcmp(mode, "uaf"))
		uaf();
	else
		return -EINVAL;
	return 0;
}

static void __exit mm11_exit(void)
{
	slub_exit();
}

module_init(mm11_init);
module_exit(mm11_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("linux-tutor ch11 lab");
