// 印出一個檔案某個 index 在 page cache 裡現在是什麼：空、shadow 或 folio 與它的旗標。
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/pagemap.h>
#include <linux/swap.h>
#include <linux/mm_inline.h>
#include <linux/xarray.h>

static char *path = "/mnt/j";
module_param(path, charp, 0);
static unsigned long index;
module_param(index, ulong, 0);

static int __init probe_init(void)
{
	struct file *f = filp_open(path, O_RDONLY, 0);
	struct address_space *mapping;
	void *e;

	if (IS_ERR(f))
		return PTR_ERR(f);
	mapping = f->f_mapping;

	/* 只為了觀察：沒有拿 folio reference，旗標是當下的快照。 */
	rcu_read_lock();
	e = xa_load(&mapping->i_pages, index);
	if (!e) {
		pr_info("ch13probe empty (nrpages=%lu)\n", mapping->nrpages);
	} else if (xa_is_value(e)) {
		pr_info("ch13probe shadow value=0x%lx (nrpages=%lu)\n",
			xa_to_value(e), mapping->nrpages);
	} else {
		struct folio *folio = e;

		pr_info("ch13probe folio lru=%d active=%d referenced=%d workingset=%d uptodate=%d order=%u\n",
			folio_test_lru(folio), folio_test_active(folio),
			folio_test_referenced(folio), folio_test_workingset(folio),
			folio_test_uptodate(folio), folio_order(folio));
#ifdef CONFIG_LRU_GEN
		/* MGLRU：gen 是世代編號（-1 表示不在世代串列上），refs 是經 fd 存取的次數。 */
		pr_info("ch13probe   gen=%d refs=%d\n", folio_lru_gen(folio), folio_lru_refs(folio));
#endif
	}
	rcu_read_unlock();
	filp_close(f, NULL);
	return 0;
}

static void __exit probe_exit(void) {}

module_init(probe_init);
module_exit(probe_exit);
MODULE_LICENSE("GPL");
