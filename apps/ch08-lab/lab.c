// SPDX-License-Identifier: GPL-2.0
/*
 * Ch8 實驗：在 QEMU virt（GICv3）上拿一條沒人用的 SPI，用軟體把它設成
 * pending，走完整的中斷路徑，再看每一段程式在什麼脈絡執行。
 * test=hard|thread|softirq|slow|bh|wq|bhwq|atomic
 */
#include <linux/module.h>
#include <linux/of.h>
#include <linux/irq.h>
#include <linux/irqdesc.h>
#include <linux/irqdomain.h>
#include <linux/interrupt.h>
#include <linux/delay.h>
#include <linux/sched/task_stack.h>
#include <linux/workqueue.h>
#include <linux/atomic.h>
#include <linux/ktime.h>

static char *test = "hard";
module_param(test, charp, 0444);
static bool oneshot = true;
module_param(oneshot, bool, 0444);

#define SPI_NR	200			/* GIC INTID = 32 + 200 */
#define NRUNS	30
#define NWORK	4

static unsigned int virq;
static int cookie;
static ktime_t t0;
static atomic_t n_hard, n_thread;

static long ms(void) { return ktime_ms_delta(ktime_get(), t0); }

static int state(enum irqchip_irq_state which)
{
	bool v = false;

	irq_get_irqchip_state(virq, which, &v);
	return v;
}

static void trigger(void)
{
	irq_set_irqchip_state(virq, IRQCHIP_STATE_PENDING, true);
}

static void show_ctx(const char *who)
{
	pr_info("ch08 %s: comm=%s preempt_count=0x%x hardirq=%d softirq=%d irqs_off=%d on_task_stack=%d\n",
		who, current->comm, preempt_count(), !!in_hardirq(),
		!!in_serving_softirq(), irqs_disabled(),
		object_is_on_stack((void *)current_stack_pointer));
}

static int get_virq(void)
{
	struct device_node *np = of_find_compatible_node(NULL, NULL, "arm,gic-v3");
	struct irq_fwspec fw = {
		.param_count = 3,
		.param = { 0 /* SPI */, SPI_NR, IRQ_TYPE_EDGE_RISING },
	};

	if (!np) {
		pr_err("ch08 no GICv3: boot with -M virt,gic-version=3\n");
		return -ENODEV;
	}
	fw.fwnode = of_fwnode_handle(np);
	virq = irq_create_fwspec_mapping(&fw);
	of_node_put(np);
	return virq ? 0 : -EINVAL;
}

/* ---- hard handler ---- */
static irqreturn_t hard_fn(int irq, void *dev)
{
	show_ctx("handler");
	pr_info("ch08 handler: in GIC: active=%d pending=%d\n",
		state(IRQCHIP_STATE_ACTIVE), state(IRQCHIP_STATE_PENDING));
	return IRQ_HANDLED;
}

static int test_hard(void)
{
	struct irq_data *d;
	struct irq_desc *desc;
	int ret = request_irq(virq, hard_fn, 0, "ch08", &cookie);

	if (ret)
		return ret;
	d = irq_get_irq_data(virq);
	desc = irq_data_to_desc(d);
	pr_info("ch08 map: hwirq=%lu -> virq=%u chip=%s flow=%ps domain=%s\n",
		d->hwirq, virq, d->chip->name, desc->handle_irq, d->domain->name);
	trigger();
	msleep(20);
	pr_info("ch08 after: active=%d pending=%d\n",
		state(IRQCHIP_STATE_ACTIVE), state(IRQCHIP_STATE_PENDING));
	free_irq(virq, &cookie);
	return 0;
}

/* ---- threaded irq ---- */
static irqreturn_t primary_fn(int irq, void *dev)
{
	int n = atomic_inc_return(&n_hard);

	pr_info("ch08 +%3ld ms primary #%d\n", ms(), n);
	return IRQ_WAKE_THREAD;
}

static irqreturn_t slow_thread_fn(int irq, void *dev)
{
	int n = atomic_inc_return(&n_thread);

	if (n == 1)
		show_ctx("thread_fn");
	if (n == 1)
		pr_info("ch08 thread_fn: policy=%u rt_priority=%u\n",
			current->policy, current->rt_priority);
	pr_info("ch08 +%3ld ms thread #%d begin, masked=%d\n",
		ms(), n, state(IRQCHIP_STATE_MASKED));
	msleep(100);
	pr_info("ch08 +%3ld ms thread #%d end\n", ms(), n);
	return IRQ_HANDLED;
}

static int test_thread(void)
{
	int ret;

	ret = request_threaded_irq(virq, NULL, slow_thread_fn, 0, "ch08", &cookie);
	pr_info("ch08 request(primary=NULL, flags=0) = %d\n", ret);
	if (!ret)
		free_irq(virq, &cookie);

	ret = request_threaded_irq(virq, primary_fn, slow_thread_fn,
				   oneshot ? IRQF_ONESHOT : 0, "ch08", &cookie);
	if (ret)
		return ret;
	pr_info("ch08 oneshot=%d\n", oneshot);
	t0 = ktime_get();
	trigger();
	msleep(30);
	pr_info("ch08 +%3ld ms trigger again\n", ms());
	trigger();
	msleep(5);
	pr_info("ch08 +%3ld ms in GIC: pending=%d masked=%d\n", ms(),
		state(IRQCHIP_STATE_PENDING), state(IRQCHIP_STATE_MASKED));
	msleep(400);
	free_irq(virq, &cookie);
	pr_info("ch08 total: primary=%d thread=%d\n",
		atomic_read(&n_hard), atomic_read(&n_thread));
	return 0;
}

/* ---- softirq ---- */
static struct tasklet_struct tl;
static char run_comm[NRUNS][TASK_COMM_LEN];
static int runs;
static DECLARE_COMPLETION(tl_done);

static unsigned int first_count[2];
static bool first_on_task_stack[2], first_softirq[2];

static void tl_fn(struct tasklet_struct *t)
{
	if (runs == 0 || runs == NRUNS - 1) {
		/* 只記下來：在這裡 printk 會喚醒 console thread，改變實驗結果 */
		int k = runs != 0;

		first_count[k] = preempt_count();
		first_softirq[k] = in_serving_softirq();
		first_on_task_stack[k] = object_is_on_stack((void *)current_stack_pointer);
	}
	strscpy(run_comm[runs], current->comm);
	if (++runs < NRUNS)
		tasklet_schedule(t);	/* raise the softirq again */
	else
		complete(&tl_done);
}

static irqreturn_t kick_fn(int irq, void *dev)
{
	tasklet_schedule(&tl);
	return IRQ_HANDLED;
}

static int test_softirq(void)
{
	int i, start = 0, ret = request_irq(virq, kick_fn, 0, "ch08", &cookie);

	if (ret)
		return ret;
	tasklet_setup(&tl, tl_fn);
	irq_set_affinity(virq, cpumask_of(1));	/* idle CPU */
	trigger();
	wait_for_completion_timeout(&tl_done, 5 * HZ);
	for (i = 0; i < 2; i++)
		pr_info("ch08 run %2d: preempt_count=0x%x softirq=%d on_task_stack=%d\n",
			i ? NRUNS : 1, first_count[i], first_softirq[i],
			first_on_task_stack[i]);
	for (i = 1; i <= runs; i++) {
		if (i < runs && !strcmp(run_comm[i], run_comm[start]))
			continue;
		pr_info("ch08 runs %2d..%2d in %s\n", start + 1, i, run_comm[start]);
		start = i;
	}
	free_irq(virq, &cookie);
	tasklet_kill(&tl);
	return 0;
}

/* ---- softirq，每輪忙算約 1 ms：看 2 ms 的時間上限怎麼生效 ---- */
#define ROUNDS	20
static s64 run_us[NRUNS];
static unsigned long run_j[NRUNS];
static ktime_t slow_t0;

static void slow_fn(struct tasklet_struct *t)
{
	if (!runs)
		slow_t0 = ktime_get();
	run_us[runs] = ktime_us_delta(ktime_get(), slow_t0);
	run_j[runs] = jiffies;
	strscpy(run_comm[runs], current->comm);
	udelay(1000);
	if (++runs < NRUNS)
		tasklet_schedule(t);
	else
		complete(&tl_done);
}

static int test_slow(void)
{
	int i, r, ret = request_irq(virq, kick_fn, 0, "ch08", &cookie);

	if (ret)
		return ret;
	tasklet_setup(&tl, slow_fn);
	irq_set_affinity(virq, cpumask_of(1));
	for (r = 1; r <= ROUNDS; r++) {
		runs = 0;
		reinit_completion(&tl_done);
		trigger();
		wait_for_completion_timeout(&tl_done, 5 * HZ);
		for (i = 1; i < runs && !strcmp(run_comm[i], run_comm[0]); i++)
			;
		pr_info("ch08 slow #%2d: %d runs in %s, then %s at +%lld us, jiffies +%lu\n", r, i,
			run_comm[0], i < runs ? run_comm[i] : "-", i < runs ? run_us[i] : -1,
			i < runs ? run_j[i] - run_j[0] : 0);
		msleep(20 + r);		/* 錯開和 tick 的相對位置 */
	}
	free_irq(virq, &cookie);
	tasklet_kill(&tl);
	return 0;
}

/* ---- local_bh_disable ---- */
static int test_bh(void)
{
	int cpu, ret = request_irq(virq, kick_fn, 0, "ch08", &cookie);

	if (ret)
		return ret;
	tasklet_setup(&tl, tl_fn);
	runs = NRUNS - 1;		/* run once */
	migrate_disable();
	cpu = smp_processor_id();
	irq_set_affinity(virq, cpumask_of(cpu));
	local_bh_disable();
	trigger();
	mdelay(20);
	pr_info("ch08 bh disabled: preempt_count=0x%x tasklet ran=%d\n",
		preempt_count(), runs == NRUNS);
	local_bh_enable();
	pr_info("ch08 bh enabled: tasklet ran=%d in %s, softirq=%d on_task_stack=%d\n",
		runs == NRUNS, run_comm[NRUNS - 1], first_softirq[1],
		first_on_task_stack[1]);
	migrate_enable();
	free_irq(virq, &cookie);
	tasklet_kill(&tl);
	return 0;
}

/* ---- workqueue ---- */
struct job {
	struct work_struct work;
	int id;
	bool busy;
	long start, end;
	pid_t pid;
};
static struct job jobs[NWORK];

static void job_fn(struct work_struct *w)
{
	struct job *j = container_of(w, struct job, work);

	j->start = ms();
	j->pid = current->pid;
	if (j->busy) {
		ktime_t end = ktime_add_ms(ktime_get(), 100);

		while (ktime_before(ktime_get(), end))
			cpu_relax();	/* 佔著 CPU 整整 100 ms */
	} else
		msleep(100);
	j->end = ms();
}

static void batch(const char *name, struct workqueue_struct *wq, bool busy)
{
	int i, k, workers = 0, overlap = 0;
	long last = 0;

	t0 = ktime_get();
	for (i = 0; i < NWORK; i++) {
		jobs[i] = (struct job){ .id = i, .busy = busy };
		INIT_WORK(&jobs[i].work, job_fn);
		queue_work_on(1, wq, &jobs[i].work);
	}
	for (i = 0; i < NWORK; i++)
		flush_work(&jobs[i].work);
	for (i = 0; i < NWORK; i++) {
		for (k = 0; k < i; k++)
			if (jobs[k].pid == jobs[i].pid)
				break;
		workers += (k == i);
		if (i && jobs[i].start < jobs[i - 1].end)
			overlap++;
		last = max(last, jobs[i].end);
	}
	for (i = 0; i < NWORK; i++)
		pr_debug("job %d %ld..%ld pid %d\n", i, jobs[i].start,
			 jobs[i].end, jobs[i].pid);
	for (i = 0; i < NWORK; i++)
		pr_info("ch08   job %d: start %3ld end %3ld pid %d\n", i,
			jobs[i].start, jobs[i].end, jobs[i].pid);
	pr_info("ch08 wq %-22s workers=%d overlapped=%d total~%ld00ms\n",
		name, workers, overlap, (last + 50) / 100);
}

static int test_wq(void)
{
	struct work_struct *w = &jobs[0].work;
	bool a, b;

	batch("percpu, sleeping:", system_percpu_wq, false);
	batch("percpu, busy:", system_percpu_wq, true);
	batch("unbound, busy:", system_dfl_wq, true);

	/* the same work item queued twice while it is still pending */
	jobs[0] = (struct job){ .busy = false };
	INIT_WORK(w, job_fn);
	preempt_disable();
	a = queue_work(system_percpu_wq, w);
	b = queue_work(system_percpu_wq, w);
	preempt_enable();
	flush_work(w);
	pr_info("ch08 queue_work twice: first=%d second=%d\n", a, b);
	return 0;
}

/* ---- BH workqueue ---- */
static void bh_job_fn(struct work_struct *w) { show_ctx("bh work"); }
static DECLARE_WORK(bh_job, bh_job_fn);

static irqreturn_t queue_bh_fn(int irq, void *dev)
{
	queue_work(system_bh_wq, &bh_job);
	return IRQ_HANDLED;
}

static int test_bhwq(void)
{
	int ret = request_irq(virq, queue_bh_fn, 0, "ch08", &cookie);

	if (ret)
		return ret;
	trigger();
	msleep(20);
	flush_work(&bh_job);
	free_irq(virq, &cookie);
	return 0;
}

/* ---- sleeping in hard irq: only report it, do not really sleep ---- */
static irqreturn_t atomic_fn(int irq, void *dev)
{
	might_sleep();
	return IRQ_HANDLED;
}

static int test_atomic(void)
{
	int ret = request_irq(virq, atomic_fn, 0, "ch08", &cookie);

	if (ret)
		return ret;
	trigger();
	msleep(200);
	pr_info("ch08 atomic test done\n");
	free_irq(virq, &cookie);
	return 0;
}

static int __init lab_init(void)
{
	int ret = get_virq();

	if (ret)
		return ret;
	if (!strcmp(test, "hard"))
		return test_hard();
	if (!strcmp(test, "thread"))
		return test_thread();
	if (!strcmp(test, "softirq"))
		return test_softirq();
	if (!strcmp(test, "slow"))
		return test_slow();
	if (!strcmp(test, "bh"))
		return test_bh();
	if (!strcmp(test, "wq"))
		return test_wq();
	if (!strcmp(test, "bhwq"))
		return test_bhwq();
	if (!strcmp(test, "atomic"))
		return test_atomic();
	return -EINVAL;
}

static void __exit lab_exit(void)
{
	irq_dispose_mapping(virq);
}

module_init(lab_init);
module_exit(lab_exit);
MODULE_LICENSE("GPL");
