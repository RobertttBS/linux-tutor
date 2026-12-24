# build: b1
# 開機完、執行 /init 之前：實體記憶體的描述結構、zone 水位、pcp 參數
tbreak run_init_process
continue
printf "ch11 sizeof page=%lu folio=%lu free_area=%lu NR_PAGE_ORDERS=%d\n", sizeof(struct page), sizeof(struct folio), sizeof(struct free_area), (int)(sizeof(((struct zone *)0)->free_area) / sizeof(struct free_area))
printf "ch11 MIGRATE_PCPTYPES=%d MIGRATE_TYPES=%d NR_PCP_LISTS=%d\n", MIGRATE_PCPTYPES, MIGRATE_TYPES, (int)(sizeof(((struct per_cpu_pages *)0)->lists) / sizeof(struct list_head))
set $z = &node_data[0]->node_zones[0]
printf "ch11 zone %s start_pfn=0x%lx _watermark min=%lu low=%lu high=%lu\n", $z->name, $z->zone_start_pfn, $z->_watermark[0], $z->_watermark[1], $z->_watermark[2]
printf "ch11 pageset_batch=%d pageset_high_min=%d\n", $z->pageset_batch, $z->pageset_high_min
