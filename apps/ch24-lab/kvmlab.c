// 最小的 KVM user program（arm64）。用法：kvmlab [mmio|fault|huge|ioevent|noioevent|irqfd|timer]…
// 不給參數就依序跑全部。guest 沒有作業系統，只有下面這段組語。
#define _GNU_SOURCE
#include <err.h>
#include <fcntl.h>
#include <linux/kvm.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/mount.h>
#include <unistd.h>

#define GUEST_BASE 0x40000000UL		// guest 實體位址（IPA）
#define GUEST_SIZE (64UL << 20)
#define MMIO       0x09000000UL		// 沒有 memslot 的位址：存取它就是 MMIO
#define REG_PUTC   0x00
#define REG_PHASE  0x08
#define REG_BELL   0x10
#define REG_IRQ    0x18
#define REG_BAD    0x20
#define REG_ID     0x28
#define DIST       0x08000000UL
#define REDIST     0x080a0000UL

enum { T_MMIO, T_FAULT, T_IOEVENT, T_IRQFD, T_TIMER };

// ---- guest 程式。進入時 x0 = 情境編號。只用 PC 相對定址，搬到哪裡都能跑。----
asm(
"	.pushsection .rodata\n"
"	.balign 4096\n"
"	.globl guest_start, guest_end\n"	// 兩個 label 要是全域符號，C 端才拿得到各自的位址
"guest_start:\n"
"	movz	x20, #0x0900, lsl #16\n"	// x20 = MMIO
"	adr	x1, guest_vectors\n"
"	msr	vbar_el1, x1\n"
"	cmp	x0, #1\n	b.eq	g_fault\n"
"	cmp	x0, #2\n	b.eq	g_ioevent\n"
"	cmp	x0, #3\n	b.eq	g_irqfd\n"
"	cmp	x0, #4\n	b.eq	g_timer\n"
// mmio：讀一個裝置暫存器，再把讀到的字元寫出去
"	ldr	w2, [x20, #0x28]\n"
"	mov	w3, #'h'\n	str	w3, [x20]\n"
"	mov	w3, #'i'\n	str	w3, [x20]\n"
"	str	w2, [x20]\n"
"	b	g_off\n"
// fault：寫 512 個新的 4K page，然後再寫一遍
"g_fault:\n"
"	str	wzr, [x20, #8]\n"		// phase
"	bl	g_touch\n"
"	str	wzr, [x20, #8]\n"
"	bl	g_touch\n"
"	str	wzr, [x20, #8]\n"
"	b	g_off\n"
"g_touch:\n"
"	movz	x1, #0x4200, lsl #16\n"	// 0x42000000
"	mov	x2, #512\n"
"1:	str	x2, [x1]\n"
"	add	x1, x1, #4096\n"
"	subs	x2, x2, #1\n	b.ne	1b\n"
"	ret\n"
// ioevent：敲 1000 次 doorbell
"g_ioevent:\n"
"	str	wzr, [x20, #8]\n"
"	mov	x2, #1000\n"
"1:	str	wzr, [x20, #0x10]\n"
"	subs	x2, x2, #1\n	b.ne	1b\n"
"	str	wzr, [x20, #8]\n"
"	b	g_off\n"
// irqfd：開 SPI 32，告訴 host 準備好了，WFI 等中斷
"g_irqfd:\n"
"	bl	g_gic\n"
"	movz	x1, #0x0800, lsl #16\n"	// GICD
"	ldr	w2, [x1, #0xc08]\n	orr	w2, w2, #2\n	str	w2, [x1, #0xc08]\n"	// SPI 32 edge
"	mov	w2, #1\n	str	w2, [x1, #0x84]\n"	// group 1
"	str	w2, [x1, #0x104]\n"		// enable
"	mov	x21, #0\n"
"	str	wzr, [x20, #8]\n"
"	b	g_wait\n"
// timer：virtual timer 10 ms 後到期（PPI 27），WFI 等它
"g_timer:\n"
"	bl	g_gic\n"
"	movz	x1, #0x080b, lsl #16\n"	// 本 CPU redistributor 的 SGI/PPI frame
"	mov	w2, #(1 << 27)\n	str	w2, [x1, #0x100]\n"
"	mrs	x2, cntfrq_el0\n	mov	x3, #100\n	udiv	x2, x2, x3\n"
"	msr	cntv_tval_el0, x2\n"
"	mov	x2, #1\n	msr	cntv_ctl_el0, x2\n"
"	mov	x21, #0\n"
"	str	wzr, [x20, #8]\n"
// 中斷保持遮住時 WFI：pending 的中斷一樣叫得醒它。醒來才開中斷讓 handler 跑。
// 先開中斷再 WFI 的話，中斷可能在 WFI 之前就處理完，WFI 從此睡死。
"g_wait:\n"
"1:	wfi\n"
"	msr	daifclr, #2\n	isb\n	msr	daifset, #2\n"
"	cbz	x21, 1b\n"
"	b	g_off\n"
// GICv3 最少設定：distributor 開 ARE 和 group 1，CPU interface 用 system register
"g_gic:\n"
"	movz	x1, #0x0800, lsl #16\n"
"	mov	w2, #0x12\n	str	w2, [x1]\n"
"	movz	x1, #0x080b, lsl #16\n"
"	mov	w2, #-1\n	str	w2, [x1, #0x80]\n"
"	mov	x2, #1\n	msr	s3_0_c12_c12_5, x2\n	isb\n"	// ICC_SRE_EL1
"	mov	x2, #0xff\n	msr	s3_0_c4_c6_0, x2\n"		// ICC_PMR_EL1
"	mov	x2, #1\n	msr	s3_0_c12_c12_7, x2\n	isb\n"	// ICC_IGRPEN1_EL1
"	ret\n"
"g_off:\n"
"	movz	x0, #0x8400, lsl #16\n	movk	x0, #8\n"	// PSCI SYSTEM_OFF
"	hvc	#0\n"
"	b	.\n"
"	.balign 2048\n"
"guest_vectors:\n"
"	.skip 0x200\n"
"	movz	x20, #0x0900, lsl #16\n	mrs	x9, esr_el1\n	str	w9, [x20, #0x20]\n	b .\n"	// sync
"	.balign 128\n"
"	mrs	x9, s3_0_c12_c12_0\n"		// ICC_IAR1_EL1：認領
"	msr	cntv_ctl_el0, xzr\n"
"	str	w9, [x20, #0x18]\n"		// 回報 INTID
"	msr	s3_0_c12_c12_1, x9\n"		// ICC_EOIR1_EL1：結束
"	mov	x21, #1\n"
"	eret\n"
"guest_end:\n"
"	.popsection\n");
extern const char guest_start[], guest_end[];

static int sys, vm, vcpu, stats_fd;
static struct kvm_run *run;

static uint64_t stat_of(const char *want)
{
	struct kvm_stats_header h;
	if (pread(stats_fd, &h, sizeof(h), 0) != sizeof(h)) err(1, "stats");
	size_t sz = sizeof(struct kvm_stats_desc) + h.name_size;
	struct kvm_stats_desc *d = malloc(sz);
	uint64_t v = 0;
	for (uint32_t i = 0; i < h.num_desc; i++) {
		if (pread(stats_fd, d, sz, h.desc_offset + i * sz) != (ssize_t)sz) err(1, "desc");
		if (!strcmp(d->name, want)) {
			if (pread(stats_fd, &v, 8, h.data_offset + d->offset) != 8) err(1, "data");
			break;
		}
	}
	free(d);
	return v;
}

// 用 tracepoint 數 stage-2 fault。沒有 tracefs 時回 -1。
#define TRACE "/sys/kernel/tracing/"
static void put(const char *file, const char *s)
{
	int fd = open(file, O_WRONLY | O_TRUNC);
	if (fd >= 0) { if (write(fd, s, strlen(s)) < 0) warn("%s", file); close(fd); }
}
static int count_faults(void)
{
	FILE *f = fopen(TRACE "trace", "r");
	char line[512];
	int n = 0;
	if (!f) return -1;
	while (fgets(line, sizeof(line), f))
		if (line[0] != '#' && strstr(line, "kvm_guest_fault:") && strstr(line, "ipa 0x42"))
			n++;
	fclose(f);
	put(TRACE "trace", "");
	return n;
}

static void gic_attr(int fd, int group, uint64_t attr, uint64_t *addr)
{
	struct kvm_device_attr a = { .group = group, .attr = attr, .addr = (uintptr_t)addr };
	if (ioctl(fd, KVM_SET_DEVICE_ATTR, &a)) err(1, "KVM_SET_DEVICE_ATTR %d/%llu", group, (unsigned long long)attr);
}

static void run_test(const char *name)
{
	int t, huge = !strcmp(name, "huge"), ioev = !strcmp(name, "ioevent");
	if (!strcmp(name, "mmio")) t = T_MMIO;
	else if (huge || !strcmp(name, "fault")) t = T_FAULT;
	else if (ioev || !strcmp(name, "noioevent")) t = T_IOEVENT;
	else if (!strcmp(name, "irqfd")) t = T_IRQFD;
	else if (!strcmp(name, "timer")) t = T_TIMER;
	else errx(1, "unknown test %s", name);
	int gic = t == T_IRQFD || t == T_TIMER;

	vm = ioctl(sys, KVM_CREATE_VM, 0);				// (1) VM fd
	if (vm < 0) err(1, "KVM_CREATE_VM");

	// (2) guest 的「實體記憶體」就是這個行程的一段 mmap
	char *mem = mmap(NULL, GUEST_SIZE + (2 << 20), PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
	if (mem == MAP_FAILED) err(1, "mmap");
	mem = (char *)(((uintptr_t)mem + (2 << 20) - 1) & ~((2UL << 20) - 1));	// 對齊 2 MiB
	madvise(mem, GUEST_SIZE, huge ? MADV_HUGEPAGE : MADV_NOHUGEPAGE);
	memcpy(mem, guest_start, guest_end - guest_start);
	struct kvm_userspace_memory_region r = {
		.slot = 0, .guest_phys_addr = GUEST_BASE, .memory_size = GUEST_SIZE, .userspace_addr = (uintptr_t)mem };
	if (ioctl(vm, KVM_SET_USER_MEMORY_REGION, &r)) err(1, "memslot");

	struct kvm_create_device cd = { .type = KVM_DEV_TYPE_ARM_VGIC_V3 };
	if (gic) {							// 中斷控制器放在核心裡
		if (ioctl(vm, KVM_CREATE_DEVICE, &cd)) err(1, "vgic");
		uint64_t d = DIST, rd = REDIST;
		gic_attr(cd.fd, KVM_DEV_ARM_VGIC_GRP_ADDR, KVM_VGIC_V3_ADDR_TYPE_DIST, &d);
		gic_attr(cd.fd, KVM_DEV_ARM_VGIC_GRP_ADDR, KVM_VGIC_V3_ADDR_TYPE_REDIST, &rd);
	}

	vcpu = ioctl(vm, KVM_CREATE_VCPU, 0);				// (3) vCPU fd
	if (vcpu < 0) err(1, "KVM_CREATE_VCPU");
	int run_size = ioctl(sys, KVM_GET_VCPU_MMAP_SIZE, 0);
	run = mmap(NULL, run_size, PROT_READ | PROT_WRITE, MAP_SHARED, vcpu, 0);
	if (run == MAP_FAILED) err(1, "mmap kvm_run");
	struct kvm_vcpu_init init;
	if (ioctl(vm, KVM_ARM_PREFERRED_TARGET, &init)) err(1, "preferred target");
	init.features[0] |= 1 << KVM_ARM_VCPU_PSCI_0_2;
	if (ioctl(vcpu, KVM_ARM_VCPU_INIT, &init)) err(1, "vcpu init");
	if (gic) gic_attr(cd.fd, KVM_DEV_ARM_VGIC_GRP_CTRL, KVM_DEV_ARM_VGIC_CTRL_INIT, NULL);

	uint64_t pc = GUEST_BASE, x0 = t;
	struct kvm_one_reg reg = { .id = KVM_REG_ARM64 | KVM_REG_SIZE_U64 | KVM_REG_ARM_CORE | KVM_REG_ARM_CORE_REG(regs.pc), .addr = (uintptr_t)&pc };
	if (ioctl(vcpu, KVM_SET_ONE_REG, &reg)) err(1, "pc");
	reg.id = KVM_REG_ARM64 | KVM_REG_SIZE_U64 | KVM_REG_ARM_CORE | KVM_REG_ARM_CORE_REG(regs.regs[0]);
	reg.addr = (uintptr_t)&x0;
	if (ioctl(vcpu, KVM_SET_ONE_REG, &reg)) err(1, "x0");
	uint64_t vb = GUEST_BASE + 0x800; reg.id = ARM64_SYS_REG(3,0,12,0,0); reg.addr=(uintptr_t)&vb; if (ioctl(vcpu, KVM_SET_ONE_REG, &reg)) err(1,"vbar");
	stats_fd = ioctl(vcpu, KVM_GET_STATS_FD, 0);

	int efd = -1;
	if (ioev) {							// doorbell 由核心直接接走
		efd = eventfd(0, EFD_NONBLOCK);
		struct kvm_ioeventfd io = { .addr = MMIO + REG_BELL, .len = 4, .fd = efd };
		if (ioctl(vm, KVM_IOEVENTFD, &io)) err(1, "KVM_IOEVENTFD");
	}
	if (t == T_IRQFD) {						// 寫 eventfd = 拉 guest 的 SPI 32
		efd = eventfd(0, 0);
		struct kvm_irqfd irq = { .fd = efd, .gsi = 0 };
		if (ioctl(vm, KVM_IRQFD, &irq)) err(1, "KVM_IRQFD");
	}
	if (t == T_FAULT) {
		put(TRACE "events/kvm/kvm_guest_fault/enable", "1");
		put(TRACE "trace", "");
	}

	printf("ch24 [%s]\n", name);
	int phase = 0;
	uint64_t user_exits = 0;
	for (;;) {
		if (ioctl(vcpu, KVM_RUN, 0)) err(1, "KVM_RUN");		// (4) 進 guest
		user_exits++;
		if (run->exit_reason == KVM_EXIT_SYSTEM_EVENT)
			break;
		if (run->exit_reason != KVM_EXIT_MMIO)
			errx(1, "exit_reason %u", run->exit_reason);
		uint64_t off = run->mmio.phys_addr - MMIO;
		uint32_t val = 0;
		if (run->mmio.is_write)
			memcpy(&val, run->mmio.data, run->mmio.len);
		if (off == REG_ID) {					// 模擬裝置的讀取
			val = '!';
			memcpy(run->mmio.data, &val, run->mmio.len);
			printf("ch24   user: read  0x%llx len %u -> '!'\n", (unsigned long long)run->mmio.phys_addr, run->mmio.len);
		} else if (off == REG_PUTC) {
			printf("ch24   user: write 0x%llx len %u  '%c'\n", (unsigned long long)run->mmio.phys_addr, run->mmio.len, val);
		} else if (off == REG_IRQ) {
			printf("ch24   user: guest took INTID %u\n", val);
		} else if (off == REG_PHASE && t == T_FAULT) {
			int n = count_faults();
			if (phase) printf("ch24   pass %d: stage-2 faults on 512 pages = %d\n", phase, n);
			phase++;
		} else if (off == REG_PHASE && t == T_IOEVENT) {
			static uint64_t u, k;
			if (!phase++) {
				u = stat_of("mmio_exit_user"); k = stat_of("mmio_exit_kernel");
			} else {
				uint64_t n = 0;
				if (efd >= 0 && read(efd, &n, 8) != 8) n = 0;
				printf("ch24   1000 doorbells: mmio_exit_kernel +%llu, mmio_exit_user +%llu, eventfd count %llu\n",
				       (unsigned long long)(stat_of("mmio_exit_kernel") - k),
				       (unsigned long long)(stat_of("mmio_exit_user") - u - 1),	// 扣掉本次 phase
				       (unsigned long long)n);
			}
		} else if (off == REG_PHASE && t == T_IRQFD) {
			uint64_t one = 1;
			printf("ch24   user: write(irqfd)\n");
			if (write(efd, &one, 8) != 8) err(1, "eventfd");
		} else if (off == REG_PHASE) {
			printf("ch24   user: timer armed\n");
		} else if (off != REG_BELL) {
			errx(1, "guest fault, ESR=0x%x", val);
		}
		fflush(stdout);
	}
	printf("ch24   end: KVM_RUN returned %llu times, hvc %llu, mmio user %llu, mmio kernel %llu\n",
	       (unsigned long long)user_exits, (unsigned long long)stat_of("hvc_exit_stat"),
	       (unsigned long long)stat_of("mmio_exit_user"), (unsigned long long)stat_of("mmio_exit_kernel"));
	printf("ch24.info   exits %llu, wfi %llu\n", (unsigned long long)stat_of("exits"), (unsigned long long)stat_of("wfi_exit_stat"));
	fflush(stdout);
	munmap(run, run_size);
	close(stats_fd); close(vcpu);
	if (efd >= 0) close(efd);
	if (gic) close(cd.fd);
	close(vm);
}

int main(int argc, char **argv)
{
	static const char *all[] = { "mmio", "fault", "huge", "noioevent", "ioevent", "irqfd", "timer" };
	setvbuf(stdout, NULL, _IOLBF, 0);
	mount("none", "/sys/kernel/tracing", "tracefs", 0, NULL);
	sys = open("/dev/kvm", O_RDWR);
	if (sys < 0) err(1, "/dev/kvm（QEMU 要加 -M virt,virtualization=on）");
	printf("ch24 KVM_GET_API_VERSION = %d\n", ioctl(sys, KVM_GET_API_VERSION, 0));
	if (argc > 1)
		for (int i = 1; i < argc; i++) run_test(argv[i]);
	else
		for (int i = 0; i < 7; i++) run_test(all[i]);
	return 0;
}
