// SPDX-License-Identifier: GPL-2.0
/* Ch10 實驗：insmod rcu10.ko mode=<gp|list|async|preempt|sleep|stall|nocs|srcu|percpu|nolock> [skip_gp=1] */
#include <linux/module.h>
#include <linux/kthread.h>
#include <linux/delay.h>
#include <linux/slab.h>
#include <linux/rcupdate.h>
#include <linux/srcu.h>
#include <linux/rculist.h>
#include <linux/sched/rt.h>

static char *mode = "gp";
module_param(mode, charp, 0444);
static bool skip_gp;		/* 1 = 換指標後不等寬限期就 kfree */
module_param(skip_gp, bool, 0444);
static int hold_ms = 200;	/* 讀者停在臨界區多久 */
module_param(hold_ms, int, 0444);

struct conf {
	int val;
	struct rcu_head rcu;
};
static struct conf __rcu *gconf;
static DEFINE_SPINLOCK(gconf_lock);	/* 只給寫者用 */
DEFINE_STATIC_SRCU(ss);
static DECLARE_COMPLETION(reader_in);
static DECLARE_COMPLETION(reader_out);

static struct conf *new_conf(int val)
{
	struct conf *c = kmalloc(sizeof(*c), GFP_KERNEL);

	BUG_ON(!c);
	c->val = val;
	return c;
}

static s64 ms_since(ktime_t t)
{
	return ktime_ms_delta(ktime_get(), t);
}

static struct task_struct *run_on(int (*fn)(void *), int cpu, const char *name)
{
	struct task_struct *t = kthread_create(fn, NULL, "%s", name);

	BUG_ON(IS_ERR(t));
	kthread_bind(t, cpu);
	wake_up_process(t);
	return t;
}

/* ---- mode=gp：讀者拿著舊指標，寫者換新的再回收 ---- */
static int gp_reader(void *unused)
{
	struct conf *c;

	rcu_read_lock();
	c = rcu_dereference(gconf);
	pr_info("ch10 reader: got val=%d\n", c->val);
	complete(&reader_in);
	mdelay(hold_ms);
	pr_info("ch10 reader: still val=%d, unlock\n", READ_ONCE(c->val));
	rcu_read_unlock();
	complete(&reader_out);
	return 0;
}

static void update_conf(int val)
{
	struct conf *n = new_conf(val), *old;
	ktime_t t = ktime_get();

	spin_lock(&gconf_lock);
	old = rcu_replace_pointer(gconf, n, lockdep_is_held(&gconf_lock));
	spin_unlock(&gconf_lock);
	pr_info("ch10 writer: published val=%d\n", val);
	if (!skip_gp)
		synchronize_rcu();
	pr_info("ch10 writer: kfree old after %lld ms\n", ms_since(t));
	kfree(old);
}

static void test_gp(void)
{
	run_on(gp_reader, 1, "ch10-reader");
	wait_for_completion(&reader_in);
	update_conf(2);
	wait_for_completion(&reader_out);
}

/* ---- mode=list：讀者停在節點 B，寫者把 B 換成 B2 ---- */
struct item {
	char name[4];
	struct list_head node;
};
static LIST_HEAD(items);
static struct item *item_b;

static struct item *new_item(const char *name)
{
	struct item *it = kmalloc(sizeof(*it), GFP_KERNEL);

	BUG_ON(!it);
	strscpy(it->name, name, sizeof(it->name));
	return it;
}

static void walk(const char *who)
{
	struct item *it;
	char buf[32] = "";

	rcu_read_lock();
	list_for_each_entry_rcu(it, &items, node) {
		strlcat(buf, " ", sizeof(buf));
		strlcat(buf, it->name, sizeof(buf));
	}
	rcu_read_unlock();
	pr_info("ch10 %s sees:%s\n", who, buf);
}

static int list_reader(void *unused)
{
	struct item *it;

	rcu_read_lock();
	list_for_each_entry_rcu(it, &items, node) {
		pr_info("ch10 old reader: at %s\n", it->name);
		if (it == item_b) {
			complete(&reader_in);
			mdelay(hold_ms);	/* 停在 B 上 */
		}
	}
	rcu_read_unlock();
	complete(&reader_out);
	return 0;
}

static void test_list(void)
{
	struct item *it, *tmp, *n = new_item("B2");

	list_add_tail_rcu(&new_item("A")->node, &items);
	item_b = new_item("B");
	list_add_tail_rcu(&item_b->node, &items);
	list_add_tail_rcu(&new_item("C")->node, &items);

	run_on(list_reader, 1, "ch10-reader");
	wait_for_completion(&reader_in);
	list_replace_rcu(&item_b->node, &n->node);	/* 只有一個寫者，不用鎖 */
	walk("new reader");
	it = list_entry(item_b->node.next, struct item, node);
	pr_info("ch10 removed B: next->name=%s prev=%px\n", it->name, item_b->node.prev);
	synchronize_rcu();
	pr_info("ch10 writer: grace period over, kfree B\n");
	kfree(item_b);
	wait_for_completion(&reader_out);
	list_for_each_entry_safe(it, tmp, &items, node)
		kfree(it);
}

/* ---- mode=async：call_rcu() 與 kfree_rcu() 不擋寫者 ---- */
static ktime_t queued_at;
static DECLARE_COMPLETION(cb_done);

static void free_cb(struct rcu_head *h)
{
	pr_info("ch10 callback: softirq=%d cpu=%d, %lld ms after call_rcu\n",
		!!in_serving_softirq(), smp_processor_id(), ms_since(queued_at));
	kfree(container_of(h, struct conf, rcu));
	complete(&cb_done);
}

static void test_async(void)
{
	struct conf *old;

	run_on(gp_reader, 1, "ch10-reader");
	wait_for_completion(&reader_in);

	old = rcu_replace_pointer(gconf, new_conf(2), 1);
	queued_at = ktime_get();
	call_rcu(&old->rcu, free_cb);
	pr_info("ch10 writer: call_rcu returned after %lld ms\n", ms_since(queued_at));

	old = rcu_replace_pointer(gconf, new_conf(3), 1);
	kfree_rcu(old, rcu);
	pr_info("ch10 writer: kfree_rcu returned after %lld ms\n", ms_since(queued_at));

	wait_for_completion(&cb_done);
	wait_for_completion(&reader_out);
}

/* ---- mode=preempt / sleep：讀者在臨界區裡讓出 CPU ---- */
static int hog(void *unused)
{
	pr_info("ch10 hog: SCHED_FIFO task takes cpu%d\n", smp_processor_id());
	mdelay(50);
	return 0;
}

static int preempt_reader(void *unused)
{
	struct task_struct *h = NULL;
	bool sleeping = !strcmp(mode, "sleep");

	if (!sleeping) {	/* kthread_create() 會睡，要在臨界區外做 */
		h = kthread_create(hog, NULL, "ch10-hog");
		BUG_ON(IS_ERR(h));
		kthread_bind(h, raw_smp_processor_id());
		sched_set_fifo(h);
	}
	rcu_read_lock();
	complete(&reader_in);
	if (sleeping) {
		msleep(hold_ms);	/* 故意犯規 */
	} else {
		wake_up_process(h);	/* 這裡就會被搶走 */
		mdelay(hold_ms);
	}
	pr_info("ch10 reader: nesting=%d blocked=%d on cpu%d\n",
		current->rcu_read_lock_nesting,
		current->rcu_read_unlock_special.b.blocked, smp_processor_id());
	rcu_read_unlock();
	pr_info("ch10 reader: after unlock nesting=%d blocked=%d\n",
		current->rcu_read_lock_nesting,
		current->rcu_read_unlock_special.b.blocked);
	complete(&reader_out);
	return 0;
}

static void test_preempt(void)
{
	ktime_t t;

	run_on(preempt_reader, 1, "ch10-reader");
	wait_for_completion(&reader_in);
	t = ktime_get();
	synchronize_rcu();
	pr_info("ch10 writer: synchronize_rcu took %lld ms\n", ms_since(t));
	wait_for_completion(&reader_out);
}

/* ---- mode=nocs：不在臨界區裡、搶佔和中斷都開著，只是佔住 CPU ---- */
static int nocs_spinner(void *unused)
{
	complete(&reader_in);
	mdelay(hold_ms);
	pr_info("ch10 spinner: done after %d ms\n", hold_ms);
	complete(&reader_out);
	return 0;
}

static void test_nocs(void)
{
	ktime_t t;

	run_on(nocs_spinner, 1, "ch10-spinner");
	wait_for_completion(&reader_in);
	t = ktime_get();
	synchronize_rcu();
	pr_info("ch10 writer: synchronize_rcu took %lld ms\n", ms_since(t));
	wait_for_completion(&reader_out);
}

/* ---- mode=srcu：讀者可以睡、可以換 CPU ---- */
static void show_counters(const char *when)
{
	int cpu;

	for_each_online_cpu(cpu) {
		struct srcu_data *sdp = per_cpu_ptr(ss.sda, cpu);

		pr_info("ch10 %s cpu%d: locks=%ld,%ld unlocks=%ld,%ld\n", when, cpu,
			atomic_long_read(&sdp->srcu_ctrs[0].srcu_locks),
			atomic_long_read(&sdp->srcu_ctrs[1].srcu_locks),
			atomic_long_read(&sdp->srcu_ctrs[0].srcu_unlocks),
			atomic_long_read(&sdp->srcu_ctrs[1].srcu_unlocks));
	}
}

static int srcu_reader(void *unused)
{
	int idx;

	set_cpus_allowed_ptr(current, cpumask_of(0));
	idx = srcu_read_lock(&ss);
	pr_info("ch10 reader: srcu_read_lock idx=%d on cpu%d\n", idx, raw_smp_processor_id());
	set_cpus_allowed_ptr(current, cpumask_of(1));
	show_counters("inside");
	complete(&reader_in);
	msleep(hold_ms);
	pr_info("ch10 reader: srcu_read_unlock on cpu%d\n", raw_smp_processor_id());
	srcu_read_unlock(&ss, idx);
	complete(&reader_out);
	return 0;
}

static void test_srcu(void)
{
	struct task_struct *r = kthread_run(srcu_reader, NULL, "ch10-reader");
	ktime_t t;

	BUG_ON(IS_ERR(r));
	wait_for_completion(&reader_in);
	t = ktime_get();
	synchronize_rcu();
	pr_info("ch10 writer: synchronize_rcu took %lld ms\n", ms_since(t));
	t = ktime_get();
	synchronize_srcu(&ss);
	pr_info("ch10 writer: synchronize_srcu took %lld ms\n", ms_since(t));
	wait_for_completion(&reader_out);
	show_counters("done");
}

/* ---- mode=percpu：this_cpu_inc() 對上「讀、加、寫」三步 ---- */
#define THREADS 4
#define LOOPS 100000
static DEFINE_PER_CPU(unsigned long, cnt_op);
static DEFINE_PER_CPU(unsigned long, cnt_split);
static atomic_t running;
static atomic_long_t migrated;

static int counter(void *unused)
{
	int i;

	for (i = 0; i < LOOPS; i++) {
		unsigned long v;
		int before;

		this_cpu_inc(cnt_op);

		before = raw_smp_processor_id();
		v = this_cpu_read(cnt_split);
		udelay(1);		/* 把窗口放大 */
		this_cpu_write(cnt_split, v + 1);
		if (raw_smp_processor_id() != before)
			atomic_long_inc(&migrated);
		cond_resched();
	}
	if (atomic_dec_and_test(&running))
		complete(&reader_out);
	return 0;
}

static void test_percpu(void)
{
	unsigned long op = 0, split = 0;
	int cpu, i;

	atomic_set(&running, THREADS);
	for (i = 0; i < THREADS; i++)
		kthread_run(counter, NULL, "ch10-cnt%d", i);
	wait_for_completion(&reader_out);
	for_each_possible_cpu(cpu) {
		pr_info("ch10 cpu%d: offset=%lx cnt_op=%lu at %px\n", cpu,
			per_cpu_offset(cpu), per_cpu(cnt_op, cpu),
			per_cpu_ptr(&cnt_op, cpu));
		op += per_cpu(cnt_op, cpu);
		split += per_cpu(cnt_split, cpu);
	}
	pr_info("ch10 expected=%d this_cpu_inc=%lu read+write=%lu migrated=%ld\n",
		THREADS * LOOPS, op, split, atomic_long_read(&migrated));
}

/* ---- mode=nolock：忘了 rcu_read_lock()（B2 的 lockdep 會抓） ---- */
static void test_nolock(void)
{
	struct conf *c = rcu_dereference(gconf);

	pr_info("ch10 nolock: read val=%d without rcu_read_lock()\n", c->val);
}

static int __init rcu10_init(void)
{
	rcu_assign_pointer(gconf, new_conf(1));
	pr_info("ch10 mode=%s skip_gp=%d\n", mode, skip_gp);
	if (!strcmp(mode, "gp"))
		test_gp();
	else if (!strcmp(mode, "list"))
		test_list();
	else if (!strcmp(mode, "stall"))
		test_gp();	/* 搭配很大的 hold_ms */
	else if (!strcmp(mode, "nocs"))
		test_nocs();
	else if (!strcmp(mode, "async"))
		test_async();
	else if (!strcmp(mode, "preempt") || !strcmp(mode, "sleep"))
		test_preempt();
	else if (!strcmp(mode, "srcu"))
		test_srcu();
	else if (!strcmp(mode, "percpu"))
		test_percpu();
	else if (!strcmp(mode, "nolock"))
		test_nolock();
	return 0;
}

static void __exit rcu10_exit(void)
{
	rcu_barrier();		/* 卸載前等自己的 callback 跑完 */
	kfree(rcu_dereference_protected(gconf, 1));
}

module_init(rcu10_init);
module_exit(rcu10_exit);
MODULE_LICENSE("GPL");
