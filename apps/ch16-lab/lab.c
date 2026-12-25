// SPDX-License-Identifier: GPL-2.0
/*
 * Ch16 實驗：timer wheel、hrtimer、跨 CPU 代跑 timer。
 * test=wheel|hr|remote
 */
#include <linux/module.h>
#include <linux/timer.h>
#include <linux/hrtimer.h>
#include <linux/delay.h>
#include <linux/jiffies.h>
#include <linux/ktime.h>
#include <linux/completion.h>
#include <linux/smp.h>

static char *test = "wheel";
module_param(test, charp, 0444);

/* ---- timer wheel ---- */
struct wt {
	struct timer_list t;
	unsigned long delta, fired;
	unsigned int idx;
	int softirq, hardirq, cpu;
};

static const unsigned long deltas[] = { 10, 62, 63, 100, 503, 504, 1000, 4100 };
#define NW ARRAY_SIZE(deltas)
static struct wt wt[NW];
static atomic_t left;
static DECLARE_COMPLETION(done);

static void wheel_fn(struct timer_list *t)
{
	struct wt *w = timer_container_of(w, t, t);

	w->fired = jiffies;
	w->softirq = !!in_serving_softirq();
	w->hardirq = !!in_hardirq();
	w->cpu = smp_processor_id();
	if (atomic_dec_and_test(&left))
		complete(&done);
}

static void test_wheel(void)
{
	unsigned long start;
	int i;

	/* 對齊到 4096 的倍數，讓每次的 bucket 到期時間都一樣 */
	msleep(jiffies_to_msecs(4096 - (jiffies & 4095)) - 20);
	while (jiffies & 4095)
		cpu_relax();
	start = jiffies;

	atomic_set(&left, NW);
	for (i = 0; i < NW; i++) {
		timer_setup(&wt[i].t, wheel_fn, TIMER_PINNED);
		wt[i].delta = deltas[i];
		mod_timer(&wt[i].t, start + deltas[i]);
		wt[i].idx = wt[i].t.flags >> TIMER_ARRAYSHIFT;
	}
	wait_for_completion(&done);
	for (i = 0; i < NW; i++) {
		pr_info("ch16 wheel delta=%4lu level=%u fired_at=+%4lu late=%3lu softirq=%d hardirq=%d\n",
			wt[i].delta, wt[i].idx / 64, wt[i].fired - start,
			wt[i].fired - start - wt[i].delta,
			wt[i].softirq, wt[i].hardirq);
		timer_shutdown_sync(&wt[i].t);
	}
}

/* ---- hrtimer ---- */
struct ht {
	struct hrtimer t;
	ktime_t fired;
	int softirq, hardirq;
	struct completion done;
};

static enum hrtimer_restart hr_fn(struct hrtimer *t)
{
	struct ht *h = container_of(t, struct ht, t);

	h->fired = ktime_get();
	h->softirq = !!in_serving_softirq();
	h->hardirq = !!in_hardirq();
	complete(&h->done);
	return HRTIMER_NORESTART;
}

static void arm(struct ht *h, enum hrtimer_mode mode, u64 ns, u64 slack)
{
	hrtimer_setup_on_stack(&h->t, hr_fn, CLOCK_MONOTONIC, mode);
	init_completion(&h->done);
	hrtimer_start_range_ns(&h->t, ns_to_ktime(ns), slack, mode);
}

static long us(ktime_t a, ktime_t b) { return (long)ktime_us_delta(a, b); }

static void test_hr(void)
{
	struct ht a, b;
	ktime_t t0;

	/* 1. 只有一個有 slack 的 timer，CPU 睡著等它 */
	t0 = ktime_get();
	arm(&a, HRTIMER_MODE_REL_PINNED, 10 * NSEC_PER_MSEC, 5 * NSEC_PER_MSEC);
	wait_for_completion(&a.done);
	pr_info("ch16 hr A alone (soft=10ms hard=15ms): fired at %ld us, hardirq=%d\n",
		us(a.fired, t0), a.hardirq);
	destroy_hrtimer_on_stack(&a.t);

	/* 2. 再加一個 12ms 整的 B */
	t0 = ktime_get();
	arm(&a, HRTIMER_MODE_REL_PINNED, 10 * NSEC_PER_MSEC, 5 * NSEC_PER_MSEC);
	arm(&b, HRTIMER_MODE_REL_PINNED, 12 * NSEC_PER_MSEC, 0);
	wait_for_completion(&a.done);
	wait_for_completion(&b.done);
	pr_info("ch16 hr A with B: A at %ld us, B at %ld us, gap %ld us\n",
		us(a.fired, t0), us(b.fired, t0), us(b.fired, a.fired));
	destroy_hrtimer_on_stack(&a.t);
	destroy_hrtimer_on_stack(&b.t);

	/* 3. SOFT 模式：callback 換到 softirq */
	arm(&a, HRTIMER_MODE_REL_PINNED_SOFT, NSEC_PER_MSEC, 0);
	wait_for_completion(&a.done);
	pr_info("ch16 hr SOFT: softirq=%d hardirq=%d\n", a.softirq, a.hardirq);
	destroy_hrtimer_on_stack(&a.t);
}

/* ---- 誰來跑一顆 idle CPU 上的 timer ---- */
struct rt {
	struct timer_list t;
	const char *name;
	unsigned long expires;
	int armed_cpu, run_cpu;
	long late;
};

static struct rt rt[2];

static void remote_fn(struct timer_list *t)
{
	struct rt *r = timer_container_of(r, t, t);

	r->run_cpu = smp_processor_id();
	r->late = jiffies - r->expires;
	if (atomic_dec_and_test(&left))
		complete(&done);
}

static void test_remote(void)
{
	int i, round;

	for (round = 0; round < 5; round++) {
		reinit_completion(&done);
		atomic_set(&left, 2);
		timer_setup(&rt[0].t, remote_fn, 0);
		rt[0].name = "plain ";
		timer_setup(&rt[1].t, remote_fn, TIMER_PINNED);
		rt[1].name = "pinned";
		for (i = 0; i < 2; i++) {
			rt[i].armed_cpu = raw_smp_processor_id();
			rt[i].expires = jiffies + (i ? 200 : 100);
			mod_timer(&rt[i].t, rt[i].expires);
		}
		wait_for_completion(&done);
		for (i = 0; i < 2; i++) {
			pr_info("ch16 remote %s armed on cpu%d, ran on cpu%d, late=%ld\n",
				rt[i].name, rt[i].armed_cpu, rt[i].run_cpu, rt[i].late);
			timer_shutdown_sync(&rt[i].t);
		}
	}
}

static int __init lab_init(void)
{
	if (!strcmp(test, "wheel"))
		test_wheel();
	else if (!strcmp(test, "hr"))
		test_hr();
	else if (!strcmp(test, "remote"))
		test_remote();
	else
		return -EINVAL;
	return 0;
}

static void __exit lab_exit(void) { }

module_init(lab_init);
module_exit(lab_exit);
MODULE_LICENSE("GPL");
