/*
 * 三個純計算的行程綁在同一顆 CPU，nice 值不同。量各自拿到的 CPU 比例。
 * 用法：trio [nice_a nice_b nice_c]，預設 0 5 -5
 */
#include "sched-common.h"

int main(int argc, char **argv)
{
	const char *name[3] = { "hog-a", "hog-b", "hog-c" };
	int nv[3] = { 0, 5, -5 };
	pid_t pid[3];
	int i;

	if (argc == 4)
		for (i = 0; i < 3; i++)
			nv[i] = atoi(argv[i + 1]);
	pin(0);		/* 量測的人待在 CPU 0 */
	for (i = 0; i < 3; i++)
		pid[i] = hog(name[i], 1, nv[i]);
	printf("trio nice = %d %d %d\n", nv[0], nv[1], nv[2]);
	shares("trio", pid, name, 3, 8);
	stop_all(pid, 3);
	return 0;
}
