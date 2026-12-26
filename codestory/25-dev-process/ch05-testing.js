'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');
const KT = 'lib/kunit/test.c';
const TC = 'lib/kunit/try-catch.c';
const H = 'tools/testing/selftests/kselftest_harness.h';

P.chapter({ series, n: 5 })

.recall('上回的工具只看程式的樣子。這回要回答：修好了嗎？拿掉你的修改，測試要失敗；加上去，要通過。這個對照就是 commit message 裡「怎麼測的」那一段。')

.section('選對測試框架', {
  goal: '知道什麼 bug 用 KUnit 測，什麼用 kselftest。',
  problem: '有的錯在一個內部函式裡，使用者空間根本呼叫不到。有的錯在系統呼叫的行為上，要開 process、開檔案才看得到。一種框架很難兩邊都方便。' })
.fig({ type: 'table', id: 'pick', title: '兩個主要框架', cols: ['', 'KUnit', 'kselftest'], rows: [
    { cells: ['跑在哪', 'kernel 裡', '使用者空間的程式或腳本'] },
    { cells: ['看得到什麼', '內部函式和結構（white box）', '系統呼叫、<code>/proc</code>、<code>/sys</code> 等公開介面'] },
    { cells: ['適合', '一個函式、一條錯誤路徑', '整個功能；新系統呼叫都應該附'] },
    { cells: ['程式放哪', '跟著子系統（例 <code>lib/tests/</code>）', '<code>tools/testing/selftests/</code>'] } ],
  caption: '依 Documentation/dev-tools/testing-overview.rst。' })
.p('我們的 bug 在一個純計算的函式，用 KUnit。KASAN、lockdep 這類除錯功能不是「會通過」的測試，但可以開著跑上面兩種。',
  { cite: ['Documentation/dev-tools/testing-overview.rst', 'They can be combined with KUnit or kselftest by'] })
.conclude('<b>手法：能在最小範圍重現就在最小範圍測</b>。',
  { proof: '文件舉例：「all new system calls should be accompanied by kselftest tests」。', cite: ['Documentation/dev-tools/testing-overview.rst', 'all new system calls should be accompanied by kselftest'] })

.section('寫一個會因為這個 bug 失敗的 case', {
  goal: '在 <code>B3</code> 上看到 3 個 <code>not ok</code>，改回正確版本後看到 3 個 <code>ok</code>。',
  problem: '用眼睛看出的 bug，需要一段能重複執行的證明。而且之後有人再「簡化」它時要擋得下來。' })
.p('<code>apps/ch25-lab/ch25_ring.c</code> 把被測函式和測試放在一起。一個 <b>case</b> 是一個接收 <code>struct kunit *</code> 的函式，<code>KUNIT_EXPECT_EQ</code> 比較兩個值。case 列成陣列，組成一個 <b>suite</b>。kernel 自己的 list 測試長一樣：')
.code({ file: 'lib/tests/list-test.c', fn: 'static void list_test_list_add_tail(struct kunit *test)', focus: { e: 'KUNIT_EXPECT_PTR_EQ(test, list.next, &a);' } })
.p('我們的三個 case 分別測空、滿、繞回。邊界值是這類環形緩衝區最容易錯的地方。註冊用一個巨集：')
.code({ file: 'include/kunit/test.h', fn: '#define __kunit_test_suites(unique_array, ...)', end: '__used __section(".kunit_test_suites") = { __VA_ARGS__ }', focus: { s: '__section(".kunit_test_suites")' } })
.p('<code>kunit_test_suite()</code> 展開後只是把指標放進一個特定的 section。編成 module 時，載入就執行；編進 kernel 時，開機晚期執行。所以新增測試不用改任何中央清單。這和 Ch1 第 3 回的 initcall 表是同一招。')
.p('把這個檔裡的 <code>- 1</code> 拿掉再編、再開機載入（在 Mac 上，教材根目錄；看完記得加回去）：')
.p(pre(`
$ tools/module.sh apps/ch25-lab b3
$ tools/vm.sh env MODS=apps/ch25-lab/ch25_ring.ko TEST=apps/ch25-lab/run.sh tools/qemu.sh b3
    # Subtest: ch25_ring
    1..3
    # ch25_ring_empty: EXPECTATION FAILED at ch25_ring.c:18
    Expected ch25_ring_space(0, 0, 8) == 7u, but
        ch25_ring_space(0, 0, 8) == 0 (0x0)
        7u == 7 (0x7)
    not ok 1 ch25_ring_empty
    ...
# ch25_ring: pass:0 fail:3 skip:0 total:3
not ok 1 ch25_ring`))
.p('輸出格式叫 <b>KTAP</b>：<code>1..3</code> 宣告有 3 個，每個以 <code>ok</code> 或 <code>not ok</code> 收尾，<code>#</code> 開頭是診斷訊息。失敗訊息直接給檔名行號、運算式和兩邊的實際值。')
.conclude('<b>手法：先讓測試失敗一次</b>，通過才有意義。',
  { proof: '有 bug：<code>pass:0 fail:3</code>；修好：<code>pass:3 fail:0 skip:0 total:3</code>。' })

.section('讓一個失敗的 case 拖不垮其他人', {
  goal: '能解釋 <code>EXPECT</code>、<code>ASSERT</code>、oops 三種失敗各停在哪裡。',
  problem: '測試跑在 kernel 裡。C 沒有例外處理。一個 case 發現前提不成立、再往下跑會解參考壞指標，要怎麼中止它，又不中止整台機器？' })
.p('答案：每個 case 開一條<b>專屬的 kernel thread</b> 來跑，「中止」就是讓這條 thread 結束。')
.code({ file: TC, fn: 'void kunit_try_catch_run(struct kunit_try_catch *try_catch, void *context)', from: 'task_struct = kthread_create(', to: 'time_remaining = wait_for_completion_timeout(',
  focus: { mk: 'task_struct = kthread_create(kunit_generic_run_threadfn_adapter,', wk: 'wake_up_process(task_struct);', wait: 'time_remaining = wait_for_completion_timeout(' } })
.p('呼叫端建立 thread、叫醒它、等它結束或逾時。<code>ASSERT</code> 失敗時走這裡：')
.code({ file: 'include/kunit/test.h', fn: '	const struct assert_class __assertion = INITIALIZER;', from: '__kunit_do_failed_assertion(test,', to: '__kunit_abort(test);', 
  focus: { rec: '__kunit_do_failed_assertion(test,', ab: '__kunit_abort(test);' } })
.p('兩種巨集都先記錄失敗。差別只在最後兩行：<code>ASSERT</code> 再呼叫 <code>__kunit_abort()</code>，它結束目前的 thread；<code>EXPECT</code> 繼續往下。')
.p('<code>apps/ch25-abort</code> 有四個 case：第一個有兩個失敗的 <code>EXPECT</code>，第二個用 <code>ASSERT</code> 失敗，第三個寫 NULL 指標，第四個正常。實際輸出（省略 oops 傾印）：')
.p(pre(`
    # expect_keeps_going: EXPECTATION FAILED at ch25_abort.c:8
    # expect_keeps_going: EXPECTATION FAILED at ch25_abort.c:9
    # expect_keeps_going: reached the end
    not ok 1 expect_keeps_going
    # assert_stops_here: ASSERTION FAILED at ch25_abort.c:15
    not ok 2 assert_stops_here
Unable to handle kernel NULL pointer dereference at virtual address 0000000000000000
Internal error: Oops: 0000000096000046 [#1]  SMP
    # oops_in_test: try faulted
    # oops_in_test: internal error occurred preventing test case from running: -4
    not ok 3 oops_in_test
    ok 4 still_runs`))
.p('把這四個 case 按時間排開。看每一列停在哪裡，再看最上面那條有沒有斷：')
.fig({ type: 'timeline', id: 'tc', title: '測試本體死了，等它的人還在',
  alt: '呼叫端從頭到尾都在。四個 case 由上到下依序執行，每個先開一條 thread 跑本體，再開另一條做清理，最後才由呼叫端印結果。EXPECT 失敗會跑完，ASSERT 失敗和 oops 停在半路，但清理和下一個 case 都照常進行',
  width: 390, height: 280, legend: '四個 case 由上到下一個接一個跑，除了最上面那條，每條橫條（包括清理）都是一條新的 thread。黃色是有失敗但跑完，紅色是停在半路。寬度不按比例。',
  items: {
    k: { shape: 'bar', x: 8, y: 22, w: 374, h: 28, label: '呼叫端 kunit_run_tests：一直在', tone: 'accent' },
    h1: { shape: 'text', x: 116, y: 58, label: '先跑本體', size: 13, anchor: 'start' }, h2: { shape: 'text', x: 252, y: 58, label: '再清理', size: 13, anchor: 'start' }, h3: { shape: 'text', x: 326, y: 58, label: '才印結果', size: 13, anchor: 'start' },
    n1: { shape: 'text', x: 8, y: 92, label: '1 EXPECT 失敗', size: 13, anchor: 'start' }, a1: { shape: 'bar', x: 116, y: 92, w: 124, h: 28, label: '記下來，跑完', tone: 'warn' }, c1: { shape: 'bar', x: 252, y: 92, w: 64, h: 28, label: '清理' }, r1: { shape: 'text', x: 330, y: 92, label: 'not ok', size: 13, anchor: 'start' },
    n2: { shape: 'text', x: 8, y: 146, label: '2 ASSERT 失敗', size: 13, anchor: 'start' }, a2: { shape: 'bar', x: 116, y: 146, w: 68, h: 28, label: '停在這', tone: 'red' }, c2: { shape: 'bar', x: 252, y: 146, w: 64, h: 28, label: '清理' }, r2: { shape: 'text', x: 330, y: 146, label: 'not ok', size: 13, anchor: 'start' },
    n3: { shape: 'text', x: 8, y: 200, label: '3 寫 NULL', size: 13, anchor: 'start' }, a3: { shape: 'bar', x: 116, y: 200, w: 68, h: 28, label: 'oops', tone: 'red' }, c3: { shape: 'bar', x: 252, y: 200, w: 64, h: 28, label: '清理' }, r3: { shape: 'text', x: 330, y: 200, label: 'not ok', size: 13, anchor: 'start' },
    n4: { shape: 'text', x: 8, y: 254, label: '4 正常', size: 13, anchor: 'start' }, a4: { shape: 'bar', x: 116, y: 254, w: 124, h: 28, label: '照樣執行', tone: 'ok' }, c4: { shape: 'bar', x: 252, y: 254, w: 64, h: 28, label: '清理' }, r4: { shape: 'text', x: 330, y: 254, label: 'ok', size: 13, anchor: 'start', tone: 'ok' } },
  edges: {}, hot: ['k', 'a4'] })
.p('死掉的是跑測試的那條 thread，呼叫端還在，所以能接著清理、印結果、跑下一個 case。逾時的時候，呼叫端會要求那條 thread 停下，等它結束後也走同一條路；它一直不結束，呼叫端就一直等。')
.aside('<p>oops 並非沒有代價。死掉的 thread 可能還拿著鎖、留著沒釋放的記憶體；後面的 case 照跑，但結果未必可信。而且 <code>panic_on_oops</code> 開著時整台會停。跑完本例，<code>/proc/sys/kernel/tainted</code> 是 266368，包含 out-of-tree module、oops、test 三個旗標。</p>', { kind: 'warn', title: '能繼續，不代表乾淨' })
.p('case 本體之後，清理（suite 的 <code>exit</code> 和 <code>kunit_kmalloc()</code> 這類受管資源）在<b>另一條</b> thread 做。用 GDB 在開機時數：<code>B3</code> 內建的 list 測試有 39+18+8 = 65 個 case，到 <code>/init</code> 之前一共起了 130 條。',
  { cite: [KT, 'kunit_try_catch_init(try_catch,', 594] })
.conclude('<b>手法：把可能失敗的工作放在可以丟棄的 thread 上</b>。',
  { proof: 'GDB（<code>verify/run.sh ch25-kunit-b3</code>）：<code>comm=kunit_try_catch</code>、<code>threads created before init=130</code>。', cite: [TC, 'kunit_try_catch_thread'] })

.section('不重編 kernel 就取得結果', {
  goal: '會用 debugfs 和 <code>kunit.py</code> 讀結果。',
  problem: '開機訊息很長，而且會被其他訊息打斷。CI 需要能判斷的結果。' })
.p('kernel 裡跑過的 suite，在 debugfs 有各自的結果檔（<code>CONFIG_KUNIT_DEBUGFS=y</code>）：')
.p(pre(`
# mount -t debugfs none /sys/kernel/debug
# ls /sys/kernel/debug/kunit
hlist            klist            list-kunit-test
# ls /sys/kernel/debug/kunit/list-kunit-test
results  run`))
.p('在 VM 裡用原始碼樹的 <code>tools/testing/kunit/kunit.py</code>。<code>parse</code> 只讀一份開機 log：')
.p(pre(`
$ K=/Volumes/LinuxSrc/linux; mkdir -p $HOME/ch25-w
$ tools/qemu.sh b3 | tee $HOME/ch25-w/boot.log      # 開完機按 Ctrl-A 再按 X 離開
$ export PYTHONDONTWRITEBYTECODE=1
$ $K/tools/testing/kunit/kunit.py parse $HOME/ch25-w/boot.log
...
Testing complete. Ran 65 tests: passed: 65`))
.p('<code>kunit.py</code> 會先切到原始碼樹，所以 log 要給絕對路徑。')
.p('<code>exec</code> 拿<b>已經編好的</b> kernel 開 QEMU 跑，可以用名稱過濾；<code>run</code> 則是設定、編譯、執行一次做完。')
.p(pre(`
$ B=$HOME/ch25-w/kb; mkdir -p $B/arch/arm64/boot
$ cp ~/build/b3/.config $B/
$ cp ~/build/b3/arch/arm64/boot/Image $B/arch/arm64/boot/Image.gz
$ $K/tools/testing/kunit/kunit.py exec --arch=arm64 --build_dir=$B "hlist.*add*"
[PASSED] hlist_test_add
Testing complete. Ran 1 tests: passed: 1`))
.aside('<p>兩段指令都在 VM 裡、從教材根目錄跑（<code>tools/vm.sh bash</code>）。存 log 和複製檔案這幾行是後來補的，<b>未驗證</b>；<code>parse</code> 和 <code>exec</code> 的輸出是先前實跑的結果。</p><p><code>$HOME/ch25-w/kb</code> 是複製出來的目錄，避免在共用的 build 目錄寫檔。<code>Image</code> 改名成 <code>Image.gz</code>，是因為 arm64 的 QEMU 設定指定這個路徑。<code>PYTHONDONTWRITEBYTECODE=1</code> 是因為原始碼樹只讀。</p><p>常見的起手式是 <code>kunit.py run</code>。它預設用 UML 編在 <code>.kunit/</code>；arm64 要加 <code>--arch=arm64</code> 走 QEMU。<code>run</code> 本章未實跑。</p>', { kind: 'deep' })
.conclude('<b>手法：輸出有固定格式，人和機器讀同一份</b>。',
  { proof: '<code>kunit.py parse</code> 對 <code>B3</code> 開機 log：<code>Ran 65 tests: passed: 65</code>。' })

.section('跑一組 kselftest 並讀懂它怎麼隔離', {
  goal: '編出 <code>core</code> 這組測試，在 QEMU 的 <code>B3</code> 上跑完。',
  problem: '系統呼叫的行為要從使用者空間測。一個 case 改了自己的 fd table 或 crash，不能影響下一個。' })
.p('harness 的 <code>TEST(名稱) { ... }</code> 巨集定義一個函式，並用 constructor 在 <code>main()</code> 之前把它登記起來。執行時每個 case <b>fork 一個子行程</b>：')
.code({ file: H, fn: 'static void __run_test(struct __fixture_metadata *f,', from: 'child = fork();', to: '__wait_for_test(t);', title: '__run_test()（節錄）',
  focus: { f: 'child = fork();', run: 't->fn(t, variant);', x: '_exit(t->exit_code);', w: '__wait_for_test(t);' } })
.p('子行程跑測試本體、用結束碼回報。父行程用 <code>pidfd</code> 加 <code>poll()</code> 等，預設上限 30 秒。跟 KUnit 同一個想法，換成使用者空間的隔離單位。', { cite: [H, '#define TEST_TIMEOUT_DEFAULT 30'] })
.p('編譯要先產生給使用者空間用的 kernel header。原始碼只讀，所以全部指到自己的目錄：')
.p(pre(`
$ make -C $K O=$HOME/ch25-w/hdr ARCH=arm64 headers
$ make -C $K/tools/testing/selftests O=$HOME/ch25-w/hdr ARCH=arm64 \\
       TARGETS=core USERLDFLAGS=-static
  CC       close_range_test
  CC       unshare_test`))
.p('靜態連結是因為 QEMU 的 initramfs 只有 busybox。編出的執行檔在 <code>O</code> 目錄的 <code>kselftest/core/</code>。用 <code>MODS=</code> 帶進 QEMU，<code>TEST=</code> 指定開機後要跑的腳本。整段在 VM 裡（<code>tools/vm.sh bash</code>，停在教材根目錄）照順序跑：')
.p(pre(`
K=/Volumes/LinuxSrc/linux; O=$HOME/ch25-ks
make -C $K O=$O ARCH=arm64 headers
make -C $K/tools/testing/selftests O=$O ARCH=arm64 TARGETS=core USERLDFLAGS=-static
MODS="$O/kselftest/core/close_range_test $O/kselftest/core/unshare_test" \\
    TEST=apps/ch25-lab/kselftest.sh tools/qemu.sh b3
rm -rf $O`))
.p('實際輸出（節錄）：')
.p(pre(`
TAP version 13
1..22
#  RUN           global.core_close_range ...
#            OK  global.core_close_range
ok 1 global.core_close_range
...
# PASSED: 22 / 22 tests passed.
# Totals: pass:22 fail:0 xfail:0 xpass:0 skip:0 error:0`))
.p('<code>-t core_close_range</code> 只跑一個。結果還有 <code>SKIP</code>：kernel 沒開某個功能時，測試要跳過而不是失敗。看到 <code>skip:</code> 不是 0 時，先查為什麼。',
  { cite: ['Documentation/dev-tools/kselftest.rst', "Don't cause the top-level \"make run_tests\" to fail if your feature is"] })
.conclude('<b>手法：每個測試一個乾淨的隔離單位</b>，一個失敗不污染下一個。',
  { proof: '<code>close_range_test</code> 22/22、<code>unshare_test</code> 1/1，兩支 exit 0。' })

.verify('<p>兩組輸出並排，就是能寫進 commit message 的測試聲明：</p>' + pre(`
修改前  # Totals: pass:0 fail:3 skip:0 total:3
修改後  # Totals: pass:3 fail:0 skip:0 total:3`) +
'<p>對照本回目標：有一個會因這個 bug 失敗的 KUnit case，讀得懂 KTAP，跑過一組 kselftest。聲明要寫清楚<b>在什麼環境</b>測（arm64 QEMU）、有沒有為了重現而改 kernel。netdev 明確要求後者。</p>')
.next('測試過了。最後一回：寄出去、回應審查、改版，直到被收下。')
.emit();
