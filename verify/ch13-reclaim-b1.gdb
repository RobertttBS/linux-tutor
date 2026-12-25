# build: b1
# 開機完、執行 /init 之前：回收與 OOM 用到的固定參數
tbreak run_init_process
continue
set $z = &node_data[0]->node_zones[0]
printf "ch13 zone %s managed=%lu min=%lu low=%lu high=%lu\n", $z->name, $z->managed_pages.counter, $z->_watermark[0], $z->_watermark[1], $z->_watermark[2]
printf "ch13 min_free_kbytes=%d watermark_scale_factor=%d\n", min_free_kbytes, watermark_scale_factor
printf "ch13 dirty_background_ratio=%d vm_dirty_ratio=%d writeback_centisecs=%u expire_centisecs=%u\n", dirty_background_ratio, vm_dirty_ratio, dirty_writeback_interval, dirty_expire_interval
printf "ch13 vm_swappiness=%d page_cluster=%d\n", vm_swappiness, page_cluster
printf "ch13 sizeof address_space=%lu swap_table=%lu swap_cluster_info=%lu lruvec.lists=%d\n", sizeof(struct address_space), sizeof(struct swap_table), sizeof(struct swap_cluster_info), (int)(sizeof(((struct lruvec *)0)->lists) / sizeof(struct list_head))
printf "ch13 bucket_order anon=%u file=%u\n", bucket_order[0], bucket_order[1]
