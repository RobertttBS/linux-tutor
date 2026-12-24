// SPDX-License-Identifier: GPL-2.0
// Ch9 量測：test=count | qspin | mutex。需要 4 顆 CPU（QEMU -smp 4）。
#include <linux/module.h>
#include <linux/kthread.h>
#include <linux/delay.h>
#include <linux/mutex.h>
#include <linux/spinlock.h>
#include <linux/sched.h>

static char *test = "qspin";
module_param(test, charp, 0444);

static struct task_struct *start_on(int (*fn)(void *), int cpu, const char *name)
{
	struct task_struct *t = kthread_create(fn, (void *)(long)cpu, "%s/%d", name, cpu);

	if (IS_ERR(t))
		return t;
	kthread_bind(t, cpu);
	get_task_struct(t);
	wake_up_process(t);
	return t;
}

static void join(struct task_struct *t)
{
	kthread_stop(t);
	put_task_struct(t);
}

static void park(void)
{
	set_current_state(TASK_INTERRUPTIBLE);
	while (!kthread_should_stop()) {
		schedule();
		set_current_state(TASK_INTERRUPTIBLE);
	}
	__set_current_state(TASK_RUNNING);
}

/* ---- count ---- */
#define LOOPS 1000000
static int plain;
static atomic_t atom;
static int locked_cnt;
static DEFINE_SPINLOCK(cnt_lock);
static atomic_t ready, finished;

static int count_fn(void *arg)
{
	int i;

	atomic_inc(&ready);
	while (atomic_read(&ready) < 4)
		cpu_relax();
	for (i = 0; i < LOOPS; i++)
		WRITE_ONCE(plain, READ_ONCE(plain) + 1);
	for (i = 0; i < LOOPS; i++)
		atomic_inc(&atom);
	for (i = 0; i < LOOPS / 10; i++) {
		spin_lock(&cnt_lock);
		locked_cnt++;
		spin_unlock(&cnt_lock);
	}
	atomic_inc(&finished);
	park();
	return 0;
}

static void run_count(void)
{
	struct task_struct *t[4];
	int i;

	for (i = 0; i < 4; i++)
		t[i] = start_on(count_fn, i, "cnt");
	while (atomic_read(&finished) < 4)
		msleep(20);
	for (i = 0; i < 4; i++)
		join(t[i]);
	pr_info("ch09 count plain=%d expect=%d\n", plain, 4 * LOOPS);
	pr_info("ch09 count atomic=%d expect=%d\n", atomic_read(&atom), 4 * LOOPS);
	pr_info("ch09 count spinlock=%d expect=%d\n", locked_cnt, 4 * LOOPS / 10);
}

/* ---- qspin ---- */
static DEFINE_SPINLOCK(q);
static int go[4];
static u32 seen[4];
static int order[4], norder;

static u32 word(void)
{
	return atomic_read(&q.rlock.raw_lock.val);
}

static void show(const char *what, u32 v)
{
	pr_info("ch09 qspin %-22s val=0x%06x tail_cpu=%d idx=%u pending=%u locked=%u\n",
		what, v, (int)(v >> 18) - 1, (v >> 16) & 3, (v >> 8) & 0xff, v & 0xff);
}

static int q_waiter(void *arg)
{
	int cpu = (long)arg;

	while (!smp_load_acquire(&go[cpu]))
		cpu_relax();
	spin_lock(&q);
	seen[cpu] = word();
	order[norder++] = cpu;
	spin_unlock(&q);
	park();
	return 0;
}

static int q_holder(void *arg)
{
	static const char *const step[] = { "", "after cpu1 arrives", "after cpu2 arrives", "after cpu3 arrives" };
	u32 v[4];
	int i;

	spin_lock(&q);
	v[0] = word();
	for (i = 1; i < 4; i++) {
		smp_store_release(&go[i], 1);
		mdelay(100);
		v[i] = word();
	}
	spin_unlock(&q);
	show("holder only", v[0]);
	for (i = 1; i < 4; i++)
		show(step[i], v[i]);
	atomic_set(&finished, 1);
	park();
	return 0;
}

static void run_qspin(void)
{
	struct task_struct *t[4];
	int i;

	for (i = 1; i < 4; i++)
		t[i] = start_on(q_waiter, i, "qw");
	msleep(20);
	t[0] = start_on(q_holder, 0, "qh");
	while (!atomic_read(&finished) || READ_ONCE(norder) < 3)
		msleep(20);
	msleep(20);
	for (i = 0; i < 3; i++) {
		char name[32];

		snprintf(name, sizeof(name), "#%d owner is cpu%d", i + 1, order[i]);
		show(name, seen[order[i]]);
	}
	show("all released", word());
	for (i = 0; i < 4; i++)
		join(t[i]);
}

/* ---- mutex ---- */
static DEFINE_MUTEX(m);
static int m_go, m_got;

static int m_waiter(void *arg)
{
	while (!smp_load_acquire(&m_go))
		cpu_relax();
	mutex_lock(&m);
	WRITE_ONCE(m_got, 1);
	mdelay(20);
	mutex_unlock(&m);
	park();
	return 0;
}

static void m_show(const char *what, struct task_struct *w)
{
	unsigned long o = atomic_long_read(&m.owner);
	struct task_struct *ot = (struct task_struct *)(o & ~7UL);

	pr_info("ch09 mutex %-24s owner=%-6s flags=0x%lx waiter: on_cpu=%d __state=0x%x queued=%d\n",
		what, ot ? ot->comm : "-", o & 7, READ_ONCE(w->on_cpu),
		READ_ONCE(w->__state), data_race(m.first_waiter) != NULL);
}

static struct task_struct *m_begin(void)
{
	struct task_struct *w;

	m_go = 0;
	m_got = 0;
	w = start_on(m_waiter, 1, "waiter");
	msleep(20);
	return w;
}

static int m_holder(void *arg)
{
	struct task_struct *w;
	bool stole;

	/* A: 持有者一直在 CPU 上 */
	w = m_begin();
	mutex_lock(&m);
	smp_store_release(&m_go, 1);
	/* 只等 2 ms。忙等越久，越可能碰到 need_resched() 而改去睡 */
	mdelay(2);
	m_show("A owner running", w);
	mutex_unlock(&m);
	join(w);

	/* B: 持有者睡著 */
	w = m_begin();
	mutex_lock(&m);
	smp_store_release(&m_go, 1);
	msleep(100);
	m_show("B owner sleeping", w);
	/* C: 放掉後立刻搶回來 */
	mutex_unlock(&m);
	mutex_lock(&m);
	mdelay(100);
	m_show("C after stealing back", w);
	mutex_unlock(&m);
	m_show("D right after unlock", w);
	stole = mutex_trylock(&m);
	pr_info("ch09 mutex D trylock right after unlock -> %d\n", stole);
	if (stole)
		mutex_unlock(&m);
	while (!READ_ONCE(m_got))
		cpu_relax();
	join(w);
	atomic_set(&finished, 1);
	park();
	return 0;
}

static void run_mutex(void)
{
	struct task_struct *h = start_on(m_holder, 0, "holder");

	while (!atomic_read(&finished))
		msleep(20);
	join(h);
}

static int __init sync_init(void)
{
	if (!strcmp(test, "count"))
		run_count();
	else if (!strcmp(test, "qspin"))
		run_qspin();
	else if (!strcmp(test, "mutex"))
		run_mutex();
	return 0;
}
static void __exit sync_exit(void)
{
}
module_init(sync_init);
module_exit(sync_exit);
MODULE_LICENSE("GPL");
