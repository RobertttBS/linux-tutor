# build: b1
hbreak kernel_execve
continue
printf "ch02 sizeof list_head=%lu hlist_head=%lu hlist_node=%lu\n", sizeof(struct list_head), sizeof(struct hlist_head), sizeof(struct hlist_node)
printf "ch02 inode hash buckets=%lu bytes=%lu\n", 1UL << i_hash_shift, (1UL << i_hash_shift) * sizeof(struct hlist_head)
set $n = sizeof(uidhash_table) / sizeof(uidhash_table[0])
printf "ch02 uidhash buckets=%d\n", $n
set $i = 0
while $i < $n
  if uidhash_table[$i].first == &root_user.uidhash_node
    printf "ch02 root_user in bucket %d\n", $i
    printf "ch02 pprev == &bucket.first: %d\n", root_user.uidhash_node.pprev == &uidhash_table[$i].first
    printf "ch02 *pprev == &node: %d\n", *root_user.uidhash_node.pprev == &root_user.uidhash_node
    printf "ch02 root_user.next is NULL: %d\n", root_user.uidhash_node.next == 0
  end
  set $i = $i + 1
end
