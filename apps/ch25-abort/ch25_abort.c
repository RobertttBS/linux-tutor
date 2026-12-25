// SPDX-License-Identifier: GPL-2.0
/* KUnit: how a failing case ends. EXPECT, ASSERT and a real oops. */
#include <kunit/test.h>
#include <linux/module.h>

static void expect_keeps_going(struct kunit *test)
{
	KUNIT_EXPECT_EQ(test, 1, 2);
	KUNIT_EXPECT_EQ(test, 3, 4);
	kunit_info(test, "reached the end\n");
}

static void assert_stops_here(struct kunit *test)
{
	KUNIT_ASSERT_EQ(test, 1, 2);
	KUNIT_EXPECT_EQ(test, 3, 4);
	kunit_info(test, "reached the end\n");
}

static void oops_in_test(struct kunit *test)
{
	int *volatile p = NULL;

	*p = 1;
}

static void still_runs(struct kunit *test)
{
	KUNIT_EXPECT_EQ(test, 1, 1);
}

static struct kunit_case cases[] = {
	KUNIT_CASE(expect_keeps_going),
	KUNIT_CASE(assert_stops_here),
	KUNIT_CASE(oops_in_test),
	KUNIT_CASE(still_runs),
	{}
};

static struct kunit_suite suite = {
	.name = "ch25_abort",
	.test_cases = cases,
};
kunit_test_suite(suite);

MODULE_DESCRIPTION("ch25: how failing KUnit cases end");
MODULE_LICENSE("GPL");
