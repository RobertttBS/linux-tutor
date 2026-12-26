'use strict';
const { P, r, series } = require('./_common.js');
const SYS = 'kernel/bpf/syscall.c';
const RELO = 'tools/lib/bpf/relo_core.c';

const W = { href: '../../codeviz/21-ebpf/overview.html', label: '逐步看：一支程式從 bpf() 到可以執行' };

P.chapter({ series, n: 1 })

.section('先看清楚程式在別處編好會卡在哪', {
  goal: '知道要交給 kernel 的是什麼，以及它帶著哪些「對不上目標 kernel」的假設。',
  problem: 'eBPF 程式是一串固定 8 byte 的虛擬指令。讀 kernel 結構的欄位時，指令裡寫的是一個數字偏移。編譯那台機器的 <code>struct task_struct</code> 和目標 kernel 的不一定一樣。結構多一個欄位，後面的偏移就全變了。' })
.p('實驗程式 <code>apps/ch21-lab/core.bpf.c</code> 故意用一個假的定義：<code>struct task_struct { int pid; int tgid; }</code>。在這份定義裡 <code>tgid</code> 在 offset 4。真正的 kernel 裡它在 offset 1660。')
.p('編譯器遇到帶 <code>preserve_access_index</code> 屬性的結構，除了照常產生指令，還多寫一筆紀錄：「第幾條指令、讀的是哪個型別的哪個成員」。紀錄的格式是 kernel UAPI：')
.code({ walk: W, file: 'include/uapi/linux/bpf.h', fn: 'struct bpf_core_relo {', focus: { off: '__u32 insn_off;', ty: '__u32 type_id;', str: '__u32 access_str_off;', kind: 'enum bpf_core_relo_kind kind;' } })
.p('四個欄位回答四個問題：改哪條指令、哪個型別、走哪條成員路徑、要的是什麼值。最後一個不只有「偏移」。也可以問欄位在不在、有多大、有沒有正負號。')
.conclude('交給 kernel 的是指令加上一張「哪裡要改」的表。偏移在載入前都只是暫定值。',
  { proof: '<code>LIBBPF_DEBUG=1</code> 時 libbpf 印出 <code>[5] struct task_struct.tgid (0:1 @ offset 4)</code>，也就是本地定義的偏移。', cite: [RELO, 'if (new_val > SHRT_MAX) {'] })

.section('用目標 kernel 的型別資訊把偏移改對', {
  goal: '指令裡的偏移換成這個 kernel 的真實值；欄位不存在時，不要默默讀錯。',
  problem: '需要一份「這個 kernel 的結構長什麼樣」的資料。除錯資訊 DWARF 太大，不能帶在執行中的系統上。需要精簡版，而且要能按名字找型別。' })
.p('這份精簡版叫 <b>BTF</b>（BPF Type Format）。每個型別的紀錄開頭是固定的 12 byte，名字放在共用的字串表：')
.code({ file: 'include/uapi/linux/btf.h', fn: 'struct btf_type {', focus: { n: '__u32 name_off;', i: '__u32 info;', s: '__u32 size;' } })
.p('後面接多少資料，看型別的種類。結構會接一串 <code>struct btf_member</code>，每個成員一筆，筆數記在 <code>info</code> 裡：')
.code({ file: 'include/uapi/linux/btf.h', fn: 'struct btf_member {', focus: { n: '__u32	name_off;', o: '__u32	offset;' } })
.p('<code>offset</code> 的單位是 bit。<code>tgid</code> 在 1660 byte，就是從它那一筆查到的（1660 × 8 = 13280 bit）。結構裡有 bitfield 時，最高 8 bit 改放 bitfield 的寬度，偏移只看低 24 bit。')
.p('kernel 建置時把 BTF 放進 image 裡，並用 <code>/sys/kernel/btf/vmlinux</code> 匯出。libbpf 讀它，依<b>名字</b>找候選型別。名字比對會忽略 <code>___</code> 後面的尾巴，所以程式可以同時宣告 <code>task_struct___old</code> 之類的多個版本。找到後比對成員路徑，算出新的值，再改指令。')
.p('下圖看 <code>tgid</code> 的偏移怎麼從 4 變成 1660：是哪一筆資料讓 libbpf 知道要改成多少。')
.fig({ type: 'tree', id: 'relo', title: '指令裡的數字是暫定的，靠名字查出真的',
  alt: '.o 檔裡有一條讀欄位的指令，偏移是 4，還有一筆紀錄，寫著這條指令要的是 task_struct 的 tgid。libbpf 拿名字到目標 kernel 的 BTF 查到 1660，把指令裡的 4 換成 1660',
  width: 390, height: 322,
  legend: '黃色是暫定的偏移，綠色是改好的。數字來自本回的實驗：假定義裡 tgid 排在 pid 後面，所以是 4。',
  items: {
    ob: { shape: 'box', x: 195, y: 80, w: 384, h: 144 },
    ot: { shape: 'text', x: 10, y: 22, label: '編譯出來的 .o 檔', anchor: 'start', size: 14 },
    it0: { shape: 'text', x: 18, y: 46, label: '指令', anchor: 'start', size: 13 },
    rt: { shape: 'text', x: 212, y: 46, label: '紀錄：這條要什麼', anchor: 'start', size: 13 },
    i0: { shape: 'box', x: 98, y: 88, w: 160, h: 56, label: '讀欄位', sub: '偏移 4', tone: 'warn' },
    rc: { shape: 'box', x: 292, y: 88, w: 160, h: 56, label: 'tgid 的偏移', sub: '在 task_struct 裡', tone: 'accent' },
    i1: { shape: 'box', x: 98, y: 254, w: 160, h: 56, label: '讀欄位', sub: '偏移 1660', tone: 'ok' },
    bt: { shape: 'box', x: 292, y: 254, w: 160, h: 56, label: 'tgid 在 1660', sub: 'task_struct' },
    it: { shape: 'text', x: 18, y: 302, label: '交給 kernel 的指令', anchor: 'start', size: 13 },
    tt: { shape: 'text', x: 212, y: 302, label: '目標 kernel 的 BTF', anchor: 'start', size: 13 } },
  edges: { a: { from: 'rc', to: 'i0' }, b: { from: 'rc', to: 'bt', label: '用名字找' }, c: { from: 'bt', to: 'i1' } },
  hot: ['rc'] })
.p('指令裡放偏移的 <code>off</code> 欄位是 16 bit，所以偏移超過 32767 就不能這樣改。改 <code>off</code> 的是這一段：')
.code({ file: RELO, fn: 'int bpf_core_patch_insn(const char *prog_name, struct bpf_insn *insn,', from: 'case BPF_LDX:', to: 'orig_val = insn->off;',
  focus: { poi: { has: 'return bpf_core_poison_insn(prog_name, relo_idx, insn, insn_idx);', near: 1089 }, val: 'if (res->validate && insn->off != orig_val) {', big: 'if (new_val > SHRT_MAX) {' } })
.p('三個保護各解決一種錯。指令裡原本的值和預期不符，代表紀錄和指令對不上，直接失敗。新偏移放不進 16 bit，也失敗。欄位在目標 kernel <b>不存在</b>時不失敗，而是把指令「下毒」：換成一個呼叫不存在 helper 的指令。')
.aside('<p>下毒而不報錯是為了這種寫法：<code>if (bpf_core_field_exists(t-&gt;newfield)) 讀 newfield;</code>。在舊 kernel 上這個分支永遠不走。verifier 不會走到死掉的分支，所以毒指令不造成影響。如果分支其實走得到，verifier 就會在那條指令拒絕。</p><p>同一份 <code>relo_core.c</code> 也編進 kernel（<code>kernel/bpf/relo_core.c</code> 整個檔就是 <code>#include</code> 它）。kernel 版給 light skeleton 使用：載入程式本身是一支 BPF 程式時，沒有使用者空間的 libbpf 可用，改由 <code>bpf_check_core_relo()</code> 呼叫 <code>bpf_core_apply()</code> 來做。</p>', { kind: 'deep' })
.p('CO-RE（Compile Once, Run Everywhere）就是這整套。它靠名字比對。能自動修正的是同名成員換位置或大小，也能查欄位、型別、enum 值在不在。成員改名、語意改變、函式消失，它都救不了。')
.conclude('<b>手法：把會變的常數延後到載入時決定，並在編譯時留下「怎麼重算」的紀錄。</b>',
  { proof: 'libbpf 印 <code>matching candidate #0 &lt;byte_off&gt; [166803] struct task_struct.tgid (0:87 @ offset 1660)</code> 和 <code>patched insn #1 (LDX/ST/STX) off 4 -&gt; 1660</code>。', cite: ['kernel/bpf/relo_core.c', '#include "../../tools/lib/bpf/relo_core.c"'] })

.section('先擋掉沒資格載入的人', {
  goal: '在花任何力氣分析之前，拒絕權限不夠或明顯過大的請求。',
  problem: 'verifier 很貴，而且它本身是攻擊面。任何人都能叫它跑的話，攻擊者可以專門找它的漏洞，或讓它耗 CPU。' })
.p('所有 BPF 操作走同一個系統呼叫 <code>bpf(cmd, attr, size)</code>。<code>attr</code> 是一個很大的 union。新 kernel 加欄位時，只能加在尾端。')
.code({ file: SYS, fn: 'static int __sys_bpf(enum bpf_cmd cmd, bpfptr_t uattr, unsigned int size,', from: 'err = bpf_check_uarg_tail_zero(uattr, sizeof(attr), size);', to: 'if (copy_from_bpfptr(&attr, uattr, size) != 0)',
  focus: { z: 'err = bpf_check_uarg_tail_zero(uattr, sizeof(attr), size);', m: 'memset(&attr, 0, sizeof(attr));' } })
.p('這是雙向相容的寫法。舊程式傳比較短的 <code>attr</code>，沒傳的部分是 0。新程式傳比 kernel 認識的更長時，多出來的部分必須全是 0，否則 kernel 回錯誤。新功能不會被舊 kernel 默默忽略。<code>bpf_prog_load()</code> 接著做資格檢查：')
.code({ file: SYS, fn: 'static int bpf_prog_load(union bpf_attr *attr, bpfptr_t uattr, struct bpf_log_attr *attr_log)', from: 'bpf_cap = bpf_token_capable(token, CAP_BPF);', to: 'multi_func = type != BPF_PROG_TYPE_STRUCT_OPS &&',
  skip: [['if (!IS_ENABLED(CONFIG_HAVE_EFFICIENT_UNALIGNED_ACCESS)', 'goto put_token;']],
  focus: { un: 'if (sysctl_unprivileged_bpf_disabled && !bpf_cap)', sz: 'attr->insn_cnt > (bpf_cap ? BPF_COMPLEXITY_LIMIT_INSNS : BPF_MAXINSNS)', ty: 'if (type != BPF_PROG_TYPE_SOCKET_FILTER &&', net: 'if (is_net_admin_prog_type(type) && !bpf_token_capable(token, CAP_NET_ADMIN))', pm: 'if (is_perfmon_prog_type(type) && !bpf_token_capable(token, CAP_PERFMON))' } })
.p('指令數上限有兩個。沒有 <code>CAP_BPF</code> 是 <code>BPF_MAXINSNS</code>（4096）。有的話是 1,000,000。很多舊資料只寫 4096，那是沒有特權的情況。')
.fig({ type: 'table', id: 'caps', title: '誰可以載入什麼', cols: ['條件', '效果'], rows: [
    { cells: ['沒有 CAP_BPF，且 <code>unprivileged_bpf_disabled</code> 不是 0', '全部拒絕'] },
    { cells: ['沒有 CAP_BPF（sysctl 為 0 時）', '只剩 socket filter 和 cgroup skb，最多 4096 條'] },
    { cells: ['網路類 program type（含 XDP、TC）', '再要 CAP_NET_ADMIN'] },
    { cells: ['追蹤類 program type', '再要 CAP_PERFMON'] } ],
  caption: '本章的 build 開了 CONFIG_BPF_UNPRIV_DEFAULT_OFF，這個 sysctl 的預設值是 2。' })
.aside('<p><code>BPF_F_TOKEN_FD</code> 是另一條路：容器裡的行程沒有全域的 <code>CAP_BPF</code>，但管理者用 bpffs 掛載發一個 token，授權特定的 cmd 和 program type。<code>bpf_token_capable()</code> 就是「有 token 就看 token 所在的 user namespace，沒有就看全域」。</p>', { kind: 'deep' })
.conclude('權限檢查排在配置記憶體和跑 verifier 之前。沒資格的請求幾乎不花成本。',
  { proof: 'root 載入一百萬圈的迴圈時走到了 verifier（印出 <code>Processed 1000001 insn</code>），表示它通過了 1M 的上限。沒權限的路徑未實測：用非 root 呼叫 <code>bpf()</code> 可確認。', cite: [SYS, 'IS_BUILTIN(CONFIG_BPF_UNPRIV_DEFAULT_OFF) ? 2 : 0;'] })

.section('讓程式類型決定它看得到什麼、叫得到什麼', {
  goal: '同一個 verifier，對掛在不同地方的程式套用不同規則。',
  problem: 'XDP 程式的參數是封包。kprobe 程式的參數是暫存器。能呼叫的 kernel 函式也完全不同。把這些寫死在 verifier 裡，每加一種掛點都要改 kernel 的分析器。' })
.p('每個 program type 註冊一組函式指標。載入時用 <code>type</code> 查表，之後 verifier 只透過這張表問問題。XDP 的那一張：')
.code({ file: 'net/core/filter.c', fn: 'const struct bpf_verifier_ops xdp_verifier_ops = {', focus: { f: '.get_func_proto		= xdp_func_proto,', a: '.is_valid_access	= xdp_is_valid_access,', c: '.convert_ctx_access	= xdp_convert_ctx_access,' } })
.p('三個問題分別是：「這個 helper 你能用嗎」「context 的這個 offset 能讀寫嗎」「驗證通過後，這次 context 存取要改成什麼指令」（第 5 回）。')
.p('程式能呼叫的 kernel 功能有兩類。')
.fig({ type: 'table', id: 'hk', title: 'helper 和 kfunc', cols: ['', 'helper', 'kfunc'], rows: [
    { cells: ['指令裡放什麼', '固定編號（UAPI）', '目標函式的 BTF id'] },
    { cells: ['參數怎麼描述', '<code>struct bpf_func_proto</code> 手寫', '從 BTF 原型推導，加 <code>KF_*</code> 旗標和參數命名後綴'] },
    { cells: ['穩定性', '視為穩定介面', '沒有穩定承諾，可改可刪'] } ],
  caption: '新增功能時，上游現在用 kfunc。' })
.p('helper 的描述長這樣。verifier 照 <code>arg1_type</code> 到 <code>arg5_type</code> 檢查呼叫當下的 R1 到 R5：')
.code({ file: 'kernel/bpf/ringbuf.c', fn: 'const struct bpf_func_proto bpf_ringbuf_reserve_proto = {', focus: { ret: '.ret_type	= RET_PTR_TO_RINGBUF_MEM_OR_NULL,', a1: '.arg1_type	= ARG_CONST_MAP_PTR,', a2: '.arg2_type	= ARG_CONST_ALLOC_SIZE_OR_ZERO,' } })
.p('kfunc 只要列進一個集合並帶旗標：')
.code({ file: 'kernel/bpf/helpers.c', fn: 'BTF_KFUNCS_START(generic_btf_ids)', from: 'BTF_ID_FLAGS(func, bpf_task_acquire,', to: 'BTF_ID_FLAGS(func, bpf_task_release, KF_RELEASE)', toNear: 5148,
  focus: { acq: 'KF_ACQUIRE | KF_RCU | KF_RET_NULL', rel: { has: 'KF_RELEASE', near: 5148 } } })
.p('三個旗標就是給 verifier 的合約：回傳的東西要歸還（<code>KF_ACQUIRE</code>）、可能是 NULL（<code>KF_RET_NULL</code>）、參數在 RCU 保護下可接受（<code>KF_RCU</code>）。第 2 回會看到合約被違反時的訊息。')
.conclude('<b>手法：分析器只認抽象的描述表，各子系統自己提供表。</b>加掛點不用改分析器的主迴圈。',
  { proof: '在 <code>paired</code> 裡呼叫 kfunc 成功，libbpf 把它解析成 <code>call bpf_task_acquire#98071</code>，98071 是這個 kernel 的 BTF id。', cite: ['kernel/bpf/helpers.c', 'register_btf_kfunc_id_set(BPF_PROG_TYPE_XDP, &generic_kfunc_set);'] })

.section('把通過驗證的程式變成一個 fd', {
  goal: '使用者空間拿到一個可以掛載、也可以直接關掉的代號。',
  problem: '載入成功的程式是一塊 kernel 記憶體。要有東西指向它，而且要在沒人用時釋放。行程當掉時也不能漏。' })
.p('<code>bpf_prog_load()</code> 的尾段依序做：跑 verifier、分配全域 id、最後建 fd。順序是刻意的：')
.code({ file: SYS, fn: 'static int bpf_prog_load(union bpf_attr *attr, bpfptr_t uattr, struct bpf_log_attr *attr_log)', from: 'err = bpf_check(&prog, attr, uattr, attr_log);', to: 'return err;', toNear: 3206,
  skip: [['err = bpf_prog_mark_insn_arrays_ready(prog);', 'bpf_prog_kallsyms_add(prog);']],
  focus: { v: 'err = bpf_check(&prog, attr, uattr, attr_log);', id: 'err = bpf_prog_alloc_id(prog);', fd: 'err = bpf_prog_new_fd(prog);', put: 'bpf_prog_put(prog);' } })
.p('一旦有了 id，別的行程就能用 <code>BPF_PROG_GET_FD_BY_ID</code> 拿到它。所以註解要求：所有通知要在建 fd 之前做完，之後的錯誤處理只能用 <code>bpf_prog_put()</code> 放掉引用，不能直接釋放。')
.p('fd 背後是一個匿名 inode。關掉 fd 就是放掉一個引用：')
.code({ file: SYS, fn: 'int bpf_prog_new_fd(struct bpf_prog *prog)', focus: { anon: 'return anon_inode_getfd("bpf-prog", &bpf_prog_fops, prog,' } })
.p('除了 fd，常見的持有者還有兩種：掛載（attach 或 <code>bpf_link</code>），以及 pin 到 bpffs 的檔案。放進 prog array（tail call 用）也算。引用歸零才釋放，而且分兩步：')
.code({ file: SYS, fn: 'static void __bpf_prog_put_noref(struct bpf_prog *prog, bool deferred)', from: 'if (deferred) {', to: '__bpf_prog_put_rcu(&prog->aux->rcu);', toNear: 2504, title: '__bpf_prog_put_noref()（節錄）',
  focus: { rcu: 'call_rcu(&prog->aux->rcu, __bpf_prog_put_rcu);', sl: 'call_rcu_tasks_trace(&prog->aux->rcu, __bpf_prog_put_rcu);' } })
.p('引用歸零時，可能還有 CPU 正在跑這支程式。執行端不拿引用，只靠 RCU 的讀端保護。所以機器碼要等一個寬限期（grace period）才能收。會睡的程式用另一種 RCU，它的讀者可以睡，所以改用 <code>call_rcu_tasks_trace()</code> 等。掛過 trampoline 的程式要先多等一段（<code>call_rcu_tasks()</code>），因為可能有 task 停在 trampoline 裡，還沒進到讀端保護。')
.p('下圖看持有者數變成 0 的那一刻：CPU 0 還在跑，記憶體多留了一段時間。')
.fig({ type: 'timeline', id: 'hold', title: '沒有持有者之後，還要等正在跑的 CPU',
  alt: '時間軸：fd 和掛載各是一個持有者。關掉 fd 後還剩掛載，拆下掛載後持有者數是 0，但 CPU 0 還在執行，等寬限期結束才釋放程式碼',
  width: 390, height: 292,
  legend: '橫軸是時間，不按比例。XDP 掛載時 driver（或 generic XDP）也握一個引用，沒畫。pin 也是持有者，畫法和掛載一樣。',
  items: {
    l0: { shape: 'text', x: 6, y: 30, label: 'fd', anchor: 'start', size: 14 },
    fd: { shape: 'bar', x: 84, y: 30, w: 102, h: 28, label: '開著', tone: 'accent' },
    l1: { shape: 'text', x: 6, y: 72, label: '掛載', anchor: 'start', size: 14 },
    lk: { shape: 'bar', x: 134, y: 72, w: 118, h: 28, label: 'bpf_link', tone: 'accent' },
    l2: { shape: 'text', x: 6, y: 114, label: '持有者數', anchor: 'start', size: 14 },
    c1: { shape: 'bar', x: 84, y: 114, w: 48, h: 28, label: '1' },
    c2: { shape: 'bar', x: 134, y: 114, w: 52, h: 28, label: '2' },
    c3: { shape: 'bar', x: 188, y: 114, w: 64, h: 28, label: '1' },
    c4: { shape: 'bar', x: 254, y: 114, w: 130, h: 28, label: '0', tone: 'mute' },
    l3: { shape: 'text', x: 6, y: 156, label: 'CPU 0', anchor: 'start', size: 14 },
    run: { shape: 'bar', x: 222, y: 156, w: 74, h: 28, label: '正在執行', tone: 'warn' },
    l4: { shape: 'text', x: 6, y: 198, label: '寬限期', anchor: 'start', size: 14 },
    gp: { shape: 'bar', x: 254, y: 198, w: 68, h: 28, label: '等它跑完', tone: 'warn' },
    l5: { shape: 'text', x: 6, y: 240, label: '程式碼', anchor: 'start', size: 14 },
    mem: { shape: 'bar', x: 84, y: 240, w: 238, h: 28, label: '記憶體還在', tone: 'ok' },
    fr: { shape: 'bar', x: 324, y: 240, w: 60, h: 28, label: '已釋放', tone: 'mute' },
    n: { shape: 'text', x: 6, y: 274, label: 'CPU 0 執行時不加引用，所以數到 0 還不能收。', anchor: 'start', size: 14 } },
  edges: {}, hot: ['run', 'gp'] })
.p('本回的實驗用 pin 代替掛載：GDB 量到的 2、1、0 是 fd 加 pin，走法相同。寬限期怎麼知道讀者都離開了，見 Ch10 第 2 回。')
.aside('<p><code>bpf_link</code> 是把「掛載」也做成一個有 fd 的物件。關掉 link 的 fd（而且沒有 pin）就自動 detach。<code>bpf_link_put()</code> 可能在 atomic context 被呼叫，所以用 workqueue 延後到可睡的環境。</p>', { kind: 'deep' })
.conclude('<b>手法：生命週期全部用同一個引用計數表達</b>，fd、檔案、掛載點都只是持有者。',
  { proof: '<code>lab hold</code> 載入後 pin 住再結束：GDB 看到 loader 關 fd 時 <code>__bpf_prog_put</code> 的 refcnt 是 2；<code>rm</code> 掉 pin 時是 1；進 <code>bpf_prog_put_deferred</code> 時是 0。', cite: [SYS, 'call_rcu_tasks_trace(&prog->aux->rcu, __bpf_prog_put_rcu);'] })

.section('掛到掛載點，並決定誰負責拆下來', {
  goal: '事件發生時程式會被呼叫，而且知道什麼情況它會被拆掉。',
  problem: '載入只得到一個 fd，沒有任何事件會呼叫它。loader 當掉時，掛上去的程式該留著還是拆掉？' })
.p('較新的做法是 <code>BPF_LINK_CREATE</code>：掛載本身變成一個有 fd 的物件 <code>bpf_link</code>。kernel 依 program type 分派：')
.code({ file: SYS, fn: 'static int link_create(union bpf_attr *attr, bpfptr_t uattr)', from: 'case BPF_PROG_TYPE_XDP:', to: 'ret = bpf_perf_link_attach(attr, prog);', title: 'link_create()（節錄）',
  focus: { x: 'ret = bpf_xdp_link_attach(attr, prog);' } })
.p('最後一個引用消失時，link 的 release 把程式從掛載點拿掉。XDP 的版本：')
.code({ file: 'net/core/dev.c', fn: 'static void bpf_xdp_link_release(struct bpf_link *link)', focus: { d: 'WARN_ON(dev_xdp_detach_link(xdp_link->dev, NULL, xdp_link));' } })
.p('舊式介面各自不同。有些也跟著某個 fd 走，有些掛上去就獨立存在：')
.fig({ type: 'table', id: 'att', title: '掛載方式與生命週期', cols: ['方式', '什麼時候拆下'], rows: [
    { cells: ['<code>bpf_link</code>', 'link 的最後一個引用消失（關 fd，且沒有 pin）'], cls: 'ok' },
    { cells: ['<code>SO_ATTACH_BPF</code>（socket filter）', 'socket 關閉'] },
    { cells: ['<code>PERF_EVENT_IOC_SET_BPF</code>（perf event）', 'perf event 的 fd 關閉'] },
    { cells: ['<code>BPF_PROG_ATTACH</code>（cgroup 等）、netlink 掛 XDP 或 tc', '明確 detach，或掛載目標消失；loader 結束不影響'], cls: 'bad' } ],
  caption: '中間兩列的 fd 在行程結束時會被關閉。沒有別的行程持有同一個 socket 或 event 時，也會拆下。' })
.conclude('<b>手法：把「掛著」也做成一個可引用計數的物件</b>，行程死掉時 kernel 自動收拾；要留下就 pin。',
  { proof: '未確認：本章 lab 只量了 pin，沒有量 attach。掛一個 XDP link 後結束 loader，用 <code>bpftool link</code> 查即可確認。', cite: [[SYS, 'static int link_create(union bpf_attr *attr, bpfptr_t uattr)'], ['kernel/events/core.c', 'perf_event_free_bpf_prog(event);', 5907]] })

.verify('<p><code>apps/ch21-lab/run.sh core</code> 與 <code>run.sh life</code> 的輸出（節錄）：</p><pre>prog \'read_pid\': relo #0: patched insn #1 (LDX/ST/STX) off 4 -&gt; 1660\n==&gt; core.bpf.o read_pid: 載入成功\n已 pin 到 /sys/fs/bpf/count\n--- loader 已結束，pin 還在\n61: xdp  name count  tag 97f5644f5ac7c461  gpl\n--- 刪掉 pin 之後\n(空白代表已釋放)</pre><p>GDB 量測 <code>verify/run.sh ch21-life-b3</code>：</p><pre>ch21 new_fd: name=count len=19 jited=1 jited_len=184 refcnt=1\nch21 __bpf_prog_put refcnt=2  ... bpf_prog_release\nch21 __bpf_prog_put refcnt=1  ... bpf_any_put &lt;- bpf_destroy_inode\nch21 bpf_prog_put_deferred refcnt=0</pre><p>對照目標：指令在載入前被改成這個 kernel 的偏移；kernel 收下它；它在最後一個持有者放手後才消失。</p>')
.next('程式交進去了，但 kernel 還沒信任它。下回看 verifier 怎麼在不執行的情況下證明每一次記憶體存取都在範圍內。')
.emit();
