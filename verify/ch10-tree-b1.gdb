# build: b1
# qemu: -smp 4
# 4 顆 CPU 本來只有一個 rcu_node。把 rcu_fanout_leaf 改成 2（開機參數 rcutree.rcu_fanout_leaf=2 的效果），看兩層的樹怎麼彙整。
tbreak rcu_init_geometry
continue
set var rcu_fanout_leaf = 2
# 之後用硬體斷點；第一個「4 顆都上線」的寬限期才印
tbreak rcu_gp_fqs_loop if rcu_state.n_online_cpus == 4
continue
printf "ch10 rcu_num_lvls=%d rcu_num_nodes=%d online=%d\n", rcu_num_lvls, rcu_num_nodes, rcu_state.n_online_cpus
set $i = 0
while $i < rcu_num_nodes
  set $n = &rcu_state.node[$i]
  printf "ch10 node[%d] level=%d cpu %d-%d grpmask=0x%lx qsmask=0x%lx\n", $i, $n->level, $n->grplo, $n->grphi, $n->grpmask, $n->qsmask
  set $i = $i + 1
end
set $seq = rcu_state.gp_seq
printf "ch10 gp started: gp_seq state=%lu\n", rcu_state.gp_seq & 3
# 各次回報的順序每次開機不同，這些行不以 ch 開頭，不進 expected
break rcu_report_qs_rnp if gps == $seq
commands
silent
printf "report: node level=%d cpu %d-%d mask=0x%lx qsmask before=0x%lx\n", rnp->level, rnp->grplo, rnp->grphi, mask, rnp->qsmask
continue
end
tbreak rcu_gp_cleanup
continue
printf "ch10 gp end: node qsmask = 0x%lx 0x%lx 0x%lx, gp_seq state=%lu\n", rcu_state.node[0].qsmask, rcu_state.node[1].qsmask, rcu_state.node[2].qsmask, rcu_state.gp_seq & 3
