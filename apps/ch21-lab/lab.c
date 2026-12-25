// Ch21 實驗的載入器。用法：
//   lab load <obj> <prog> [log_level]   只載入一支程式，印 verifier 的結果
//   lab run  <obj> <prog> <次數>        載入後用 BPF_PROG_TEST_RUN 執行
//   lab rb   <obj>                      跑 ringbuf 實驗，從 user space 讀出事件與 map
//   lab hold <obj> <prog> <pin路徑>     載入、pin 住、關掉 fd，示範 refcount
#include <bpf/bpf.h>
#include <bpf/libbpf.h>
#include <errno.h>
#include <stdbool.h>
#include <sys/mman.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static char logbuf[1 << 22];
static int verbose_libbpf;

static int print_fn(enum libbpf_print_level lvl, const char *fmt, va_list ap)
{
	if (lvl == LIBBPF_DEBUG && !verbose_libbpf)
		return 0;
	return vprintf(fmt, ap);
}

static struct bpf_object *load_one(const char *path, const char *name, int level,
				   struct bpf_program **out, int *err)
{
	struct bpf_object *obj = bpf_object__open_file(path, NULL);
	struct bpf_program *p, *found = NULL;

	if (!obj) { perror("open"); exit(1); }
	bpf_object__for_each_program(p, obj) {
		bool me = !strcmp(bpf_program__name(p), name);

		bpf_program__set_autoload(p, me);
		if (me)
			found = p;
	}
	if (!found) { fprintf(stderr, "沒有程式 %s\n", name); exit(1); }
	bpf_program__set_log_buf(found, logbuf, sizeof(logbuf));
	bpf_program__set_log_level(found, level);
	*err = bpf_object__load(obj);
	*out = found;
	return obj;
}

static void run(int fd, int repeat)
{
	char pkt[64] = { [12] = 0x08 };
	LIBBPF_OPTS(bpf_test_run_opts, o, .data_in = pkt, .data_size_in = sizeof(pkt),
		    .repeat = repeat);

	if (bpf_prog_test_run_opts(fd, &o))
		perror("test_run");
	else
		printf("retval=%u\n", o.retval);
}

int main(int argc, char **argv)
{
	struct bpf_program *p;
	struct bpf_object *obj;
	int err;

	setvbuf(stdout, NULL, _IONBF, 0);
	libbpf_set_print(print_fn);
	if (getenv("LIBBPF_DEBUG"))
		verbose_libbpf = 1;
	if (argc < 3)
		return 1;

	if (!strcmp(argv[1], "load")) {
		int level = argc > 4 ? atoi(argv[4]) : 1;

		obj = load_one(argv[2], argv[3], level | 4, &p, &err);
		fputs(logbuf, stdout);
		printf("==> %s %s: %s\n", argv[2], argv[3], err ? strerror(-err) : "載入成功");
	} else if (!strcmp(argv[1], "run")) {
		obj = load_one(argv[2], argv[3], 0, &p, &err);
		if (err)
			return 1;
		run(bpf_program__fd(p), atoi(argv[4]));
		if (argc > 5) {		/* 留著程式，讓 bpftool 可以看 */
			pause();
		}
	} else if (!strcmp(argv[1], "hold")) {
		obj = load_one(argv[2], argv[3], 0, &p, &err);
		if (err)
			return 1;
		if (bpf_program__pin(p, argv[4]))
			perror("pin");
		printf("已 pin 到 %s\n", argv[4]);
	} else if (!strcmp(argv[1], "rb")) {
		struct bpf_map *h, *pc, *rb;
		__u32 key = 7, zero = 0;
		__u64 v = 0, pcpu[64] = {};
		int ncpu = libbpf_num_possible_cpus();

		obj = load_one(argv[2], "produce", 0, &p, &err);
		if (err)
			return 1;
		run(bpf_program__fd(p), 3);
		h = bpf_object__find_map_by_name(obj, "h");
		pc = bpf_object__find_map_by_name(obj, "pc");
		rb = bpf_object__find_map_by_name(obj, "rb");
		if (!bpf_map_lookup_elem(bpf_map__fd(h), &key, &v))
			printf("hash[7]=%llu\n", v);
		if (!bpf_map_lookup_elem(bpf_map__fd(pc), &zero, pcpu))
			for (int i = 0; i < ncpu; i++)
				printf("percpu cpu%d=%llu\n", i, pcpu[i]);
		/* ringbuf：直接 mmap 看記錄 header */
		long page = sysconf(_SC_PAGESIZE);
		unsigned long *cons = mmap(NULL, page, PROT_READ | PROT_WRITE, MAP_SHARED,
					   bpf_map__fd(rb), 0);
		char *prod = mmap(NULL, page + 2 * 4096, PROT_READ, MAP_SHARED,
				  bpf_map__fd(rb), page);
		if (cons == MAP_FAILED || prod == MAP_FAILED) { perror("mmap"); return 1; }
		unsigned long pp = __atomic_load_n((unsigned long *)prod, __ATOMIC_ACQUIRE);

		printf("producer_pos=%lu consumer_pos=%lu\n", pp, *cons);
		for (unsigned long off = *cons; off < pp; ) {
			unsigned int *hdr = (void *)(prod + page + (off & 4095));
			unsigned int len = __atomic_load_n(hdr, __ATOMIC_ACQUIRE);
			unsigned int n = len & ~(3u << 30);

			printf("record @%lu len=%u busy=%u seq=%u\n", off, n, len >> 31, hdr[3]);
			off += (n + 8 + 7) & ~7ul;
		}
	}
	return 0;
}
