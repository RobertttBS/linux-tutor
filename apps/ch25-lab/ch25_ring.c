// SPDX-License-Identifier: GPL-2.0
/*
 * Ring buffer space helper and its KUnit test.
 * Teaching example: the helper is not part of the kernel tree.
 */
#include <kunit/test.h>
#include <linux/module.h>

/* Free slots in a ring of 'size' entries (power of two). One slot stays empty. */
static unsigned int ch25_ring_space(unsigned int head, unsigned int tail,
				    unsigned int size)
{
	return (tail - head - 1) & (size - 1);
}

static void ch25_ring_empty(struct kunit *test)
{
	KUNIT_EXPECT_EQ(test, ch25_ring_space(0, 0, 8), 7u);
}

static void ch25_ring_full(struct kunit *test)
{
	KUNIT_EXPECT_EQ(test, ch25_ring_space(7, 0, 8), 0u);
}

static void ch25_ring_wrapped(struct kunit *test)
{
	KUNIT_EXPECT_EQ(test, ch25_ring_space(2, 5, 8), 2u);
}

static struct kunit_case ch25_ring_cases[] = {
	KUNIT_CASE(ch25_ring_empty),
	KUNIT_CASE(ch25_ring_full),
	KUNIT_CASE(ch25_ring_wrapped),
	{}
};

static struct kunit_suite ch25_ring_suite = {
	.name = "ch25_ring",
	.test_cases = ch25_ring_cases,
};
kunit_test_suite(ch25_ring_suite);

MODULE_DESCRIPTION("ch25 lab: ring space helper with KUnit test");
MODULE_LICENSE("GPL");
