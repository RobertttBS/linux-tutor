'use strict';
const { r, chapter } = require('./_common');
const UN = 'kernel/user_namespace.c', CAP = 'security/commoncap.c', CK = 'kernel/capability.c';

chapter(3)
.recall('<p>namespace 各自有一份名稱和狀態。建立它們需要 <code>CAP_SYS_ADMIN</code>，只有 <code>CLONE_NEWUSER</code> 例外。上回也看到 <code>struct net</code> 有一個 <code>user_ns</code> 欄位。這回看它做什麼用。</p>')

.section('讓 capability 有適用範圍', {
  goal: '一個行程可以「擁有 capability」，同時對主機沒有任何額外權力。',
  problem: '課本的權限模型：root 什麼都能做，其他人不行。capability 把 root 切成幾十個 bit，但 bit 有開就全系統有效。要讓容器裡的人當 root，這個 bit 必須只在某個範圍內有效。' })
.p('範圍就是 <b>user namespace</b>。cred 裡的 capability 集合是相對 <code>cred-&gt;user_ns</code> 的。建立新的 user namespace 時，新 cred 拿到全滿的集合：')
.code({ file: UN, fn: 'static void set_cred_user_ns(struct cred *cred, struct user_namespace *user_ns)', focus: { p: 'cred->cap_permitted = CAP_FULL_SET;', e: 'cred->cap_effective = CAP_FULL_SET;', ns: 'cred->user_ns = user_ns;' } })
.p('全滿沒有問題，因為這些 bit 只對「這個 namespace 和它的子孫」有意義。<code>create_user_ns()</code> 記下父 namespace 和建立者的 euid：')
.code({ title: 'create_user_ns()（節錄）', file: UN, fn: 'int create_user_ns(struct cred *new)', from: 'ret = -ENOSPC;', to: 'goto fail_dec;', toNear: 113,
  focus: { lv: 'if (parent_ns->level > 32)', uc: 'ucounts = inc_user_namespaces(parent_ns, owner);', ch: 'if (current_chrooted())' } })
.p('任何人都能呼叫它，所以要有上限：巢狀深度、每個使用者能建的數量（<code>ucounts</code>）。被 <code>chroot</code> 的行程不准建，否則可以靠新的權限逃出根目錄限制。')
.conclude('<b>手法：權限是一對 (capability, 範圍)</b>，不是單一的 bit。', { proof: '<code>user</code> 項目：uid 1000 <code>unshare(NEWUSER)</code> 前 <code>CapEff=0000000000000000</code>，之後 <code>000001ffffffffff</code>。', cite: [UN, 'Start with the same capabilities as init but useless for doing'] })

.section('用一條往上走的迴圈決定准不准', {
  goal: '能用手推一次權限檢查的結果。',
  problem: '有了巢狀的 namespace，「我有沒有 CAP_X」要改問「我對<b>這個物件</b>有沒有 CAP_X」。物件屬於某個 user namespace。父 namespace 的管理者應該管得到子 namespace，反過來不行。' })
.p('每個需要保護的資源都記著擁有它的 user namespace：net namespace、UTS namespace、掛載表、檔案系統的 superblock。檢查時把它當 <code>target_ns</code>：')
.code({ file: CAP, fn: 'static inline int cap_capable_helper(const struct cred *cred,', focus: {
  same: 'if (likely(ns == cred_ns))', stop: 'if (ns->level <= cred_ns->level)', own: 'if ((ns->parent == cred_ns) && uid_eq(ns->owner, cred->euid))', up: 'ns = ns->parent;' } })
.p('從目標往父層走。走到自己所在的那一層，看自己的 <code>cap_effective</code>。途中如果目標本身或它的某個祖先是「我這層的直接子 namespace，而且是我建的」，直接通過。走到比自己高或一樣深卻還沒遇到，拒絕。')
.p('看下面的 <code>ns</code>：它從資源的主人出發，只會往上走。')
.fig({ type: 'anim', id: 'walk', title: '從資源的主人往上，找行程所在的那層',
  alt: '行程在 level 1。改 level 2 擁有的 C，往上走一層就遇到行程所在的那層，准。改 level 0 擁有的 A，往上走不會遇到，拒絕',
  width: 390, height: 300, legend: '程式裡的 ns 是現在檢查的那一層，cred_ns 是行程所在的那一層。level 2 由另一個 uid 建立，所以「&& …」那個條件不成立。程式碼節錄自 cap_capable_helper()，有縮短。',
  code: { cite: CAP, lines: ['for (;;) {', '  if (likely(ns == cred_ns))', '    return cap_raised(…) ? 0 : -EPERM;', '  if (ns->level <= cred_ns->level)', '    return -EPERM;', '  if ((ns->parent == cred_ns) && …)', '    return 0;', '  ns = ns->parent;', '}'],
    src: [null, null, 'return cap_raised(cred->cap_effective, cap) ? 0 : -EPERM;', null, null, 'if ((ns->parent == cred_ns) && uid_eq(ns->owner, cred->euid))', null, null, null] },
  items: { h1: { shape: 'text', x: 152, y: 18, label: 'user namespace', size: 14 }, h2: { shape: 'text', x: 330, y: 18, label: '資源', size: 14 },
    n0: { shape: 'box', x: 152, y: 62, w: 130, h: 52, label: 'level 0', sub: '主機' }, n1: { shape: 'box', x: 152, y: 146, w: 130, h: 52, label: 'level 1', sub: '行程，cred_ns', tone: 'accent' }, n2: { shape: 'box', x: 152, y: 230, w: 130, h: 52, label: 'level 2' },
    ra: { shape: 'box', x: 330, y: 62, w: 100, h: 48, label: 'A' }, rb: { shape: 'box', x: 330, y: 146, w: 100, h: 48, label: 'B' }, rc: { shape: 'box', x: 330, y: 230, w: 100, h: 48, label: 'C' },
    ns: { shape: 'box', x: 38, y: 230, w: 52, h: 36, label: 'ns', tone: 'warn' }, res: { shape: 'text', x: 195, y: 282, label: '行程的 capability 全滿', size: 14 } },
  edges: { u1: { from: 'n1', to: 'n0' }, u2: { from: 'n2', to: 'n1' }, oa: { from: 'ra', to: 'n0' }, ob: { from: 'rb', to: 'n1' }, oc: { from: 'rc', to: 'n2' } }, hidden: ['ns'],
  steps: [
    { say: '行程在 level 1，capability 全滿。橫的箭頭指向資源的主人，直的箭頭指向父層。', hot: ['n1', 'oa', 'ob', 'oc'] },
    { say: '行程要改 C。檢查從 C 的主人 level 2 開始，這不是行程所在的那層。', line: 1, show: ['ns'], hot: ['ns', 'oc'], set: { rc: { tone: 'warn' }, res: { label: '改 C：檢查中' } } },
    { say: 'level 2 比行程那層深，還有機會遇到，所以往上走一層。', line: 7, set: { ns: { y: 146 } }, hot: ['ns', 'u2'] },
    { say: '這就是行程所在的那層。看行程的 capability：有，准。', line: 2, set: { res: { label: '改 C：准', tone: 'ok' }, rc: { tone: 'ok' } }, hot: ['n1', 'res'] },
    { say: '換一次檢查：行程要改 A。從 A 的主人 level 0 開始，這不是行程所在的那層。', line: 1, set: { ns: { y: 62 }, ra: { tone: 'warn' }, rc: { tone: 'plain' }, res: { label: '改 A：檢查中', tone: 'plain' } }, hot: ['ns', 'oa'] },
    { say: 'level 0 已經比行程那層高，再往上也遇不到。條件成立就拒絕，連 capability 都不用看。', line: 3, set: { ra: { tone: 'red' }, res: { label: '改 A：EPERM', tone: 'red' } }, hot: ['res'] } ] })
.p('另有一個例外：建立者站在父層時，對自己建的 namespace 直接通過，不看 <code>cap_effective</code>。下表是三次 <code>sethostname()</code> 的實測，第二列就是動畫的第 5、6 步。')
.fig({ type: 'table', id: 't3', title: '實測（cap=21 是 CAP_SYS_ADMIN）', cols: ['時機', 'target level', 'cred level', 'cap_effective 有 bit', '結果'], rows: [
  { cells: ['unshare 之前', '0', '0', '沒有', '<code>-EPERM</code>'] }, { cells: ['unshare(NEWUSER) 之後', '0', '1', '有', '<code>-EPERM</code>'], cls: 'hot' }, { cells: ['再 unshare(NEWUTS)', '1', '1', '有', '0（准）'], cls: 'ok' } ] })
.p('中間那一列最值得看：bit 開著，仍然被拒，因為目標在上層。')
.conclude('<b>能力只往下有效。</b>要改一個東西，它的擁有者必須是你的 namespace 或子孫。', { proof: '<code>verify/ch23-user-b3</code> 三次 <code>cap_capable</code> 回傳 <code>-1</code>、<code>-1</code>、<code>0</code>。' })

.section('讓其他 namespace 認得自己的主人', {
  goal: '一般使用者一次建好 user、mount、network、UTS namespace，而且對後三者有權限。',
  problem: '上表顯示能力要和資源的擁有者對得上。如果其他 namespace 在 user namespace 之前建立，它們的擁有者就是初始 namespace，新的 root 管不到。一次呼叫帶多個 flag 時，順序由 kernel 決定。' })
.p('<code>unshare()</code> 先建 user namespace 的 cred，再把它傳給其他種類：')
.code({ title: 'ksys_unshare()（節錄）', file: 'kernel/fork.c', fn: 'int ksys_unshare(unsigned long unshare_flags)', from: 'err = unshare_userns(unshare_flags, &new_cred);', to: 'goto bad_unshare_cleanup_cred;',
  focus: { u: { has: 'err = unshare_userns(unshare_flags, &new_cred);', refs: ['ord-e'] }, n: { has: 'err = unshare_nsproxy_namespaces(unshare_flags, &new_nsproxy,', refs: ['ord-d'] }, c: 'new_cred, new_fs);' } })
.p('這時 <code>new_cred</code> 還沒裝到 <code>current</code> 上。它只是被當參數傳下去，權限檢查和「擁有者是誰」都用它的 <code>user_ns</code>。全部成功後才 <code>commit_creds()</code>。任何一步失敗，行程的身分完全沒變。')
.p('比較兩種順序，看新的網路歸誰：')
.fig({ type: 'tree', id: 'ord', title: '誰先建好，決定網路歸誰',
  alt: '假設先建網路，它的主人是主機的 user namespace，新的 root 改不了。實際先建 user namespace，網路的主人就是它，新的 root 可以改',
  width: 390, height: 290, legend: 'userns 是 user namespace 的簡寫。以一次 unshare() 同時要 user 和 network 為例，掛載表和主機名稱也一樣。',
  items: { t1: { shape: 'text', x: 8, y: 18, label: '假設：先建網路', anchor: 'start', size: 14 }, a: { shape: 'box', x: 70, y: 66, w: 124, h: 48, label: '新的網路' }, b: { shape: 'box', x: 300, y: 66, w: 160, h: 48, label: '主機的 userns', sub: 'level 0' },
    c: { shape: 'text', x: 8, y: 116, label: '新的 root 在 level 1，改 level 0 的東西：EPERM', anchor: 'start', size: 14, tone: 'red' },
    t2: { shape: 'text', x: 8, y: 170, label: '實際：先建 user namespace', anchor: 'start', size: 14 }, d: { shape: 'box', x: 70, y: 218, w: 124, h: 48, label: '新的網路', tone: 'ok' }, e: { shape: 'box', x: 300, y: 218, w: 160, h: 48, label: '新的 userns', sub: 'level 1', tone: 'ok' },
    f: { shape: 'text', x: 8, y: 270, label: '新的 root 也在 level 1：可以設定這個網路', anchor: 'start', size: 14, tone: 'ok' } },
  edges: { x: { from: 'a', to: 'b', label: '主人' }, y: { from: 'd', to: 'e', label: '主人' } } })
.p('先有主人，才有財產。最後才由 <code>commit_creds()</code> 換上新身分。')
.p('<code>clone()</code> 是一樣的順序：<code>copy_process()</code> 先做 <code>copy_creds()</code>，後做 <code>copy_namespaces()</code>。')
.p('每個 namespace 建立時把擁有者存下來，例如 <code>copy_net_ns()</code> 的 <code>preinit_net(net, user_ns)</code>。檔案介面的擁有者也跟著它走：')
.code({ file: 'net/core/net_namespace.c', fn: 'void net_ns_get_ownership(const struct net *net, kuid_t *uid, kgid_t *gid)', from: 'kuid_t ns_root_uid = make_kuid(net->user_ns, 0);', to: '*uid = ns_root_uid;', focus: { m: 'kuid_t ns_root_uid = make_kuid(net->user_ns, 0);' } })
.p('也就是「這個網路 stack 的 sysfs 節點，屬於它主人那個 namespace 的 uid 0」。寫新的 per-net 介面時，檔案擁有者和權限檢查要用同一個 <code>net-&gt;user_ns</code>。')
.conclude('<b>手法：資源在建立時記下擁有者，之後的檢查都問資源，不問呼叫者在哪裡。</b>', { proof: '<code>verify/ch23-user-b3</code>：unshare(NEWUTS) 之後 <code>target_ns-&gt;level=1</code>，新的 UTS namespace 屬於新的 user namespace，<code>cap_capable</code> 回 0。' })

.section('讓寫 kernel 程式的人問對問題', {
  goal: '分辨什麼時候用 <code>capable()</code>、什麼時候用 <code>ns_capable()</code>。',
  problem: '既有的程式碼到處是 <code>capable(CAP_X)</code>。改成對每個 namespace 生效會開出漏洞，不改又讓容器裡的功能不能用。' })
.code({ file: CK, fn: 'bool capable(int cap)', focus: { a: 'return ns_capable(&init_user_ns, cap);' } })
.p('<code>capable()</code> 就是「對初始 user namespace 有沒有」。用 user namespace 的容器裡，root 永遠過不了。這是<b>安全的預設</b>。沒用 <code>CLONE_NEWUSER</code> 的容器不同：裡面的 uid 0 就是主機的 uid 0，<code>capable()</code> 會照它的 capability 放行，限制要靠丟掉 capability、seccomp 和 LSM。只有當操作影響的範圍確定限於某個 namespace 擁有的物件，才能改成 <code>ns_capable(那個物件的擁有者, …)</code>。')
.fig({ type: 'table', id: 't4', title: '同一個「user namespace 裡的 root」', cols: ['操作', '問誰', '結果'], rows: [
  { cells: ['改自己 UTS ns 的主機名稱', '<code>ns_capable(uts_ns-&gt;user_ns, CAP_SYS_ADMIN)</code>', '准'] },
  { cells: ['建字元裝置 <code>mknod</code>', '<code>capable(CAP_MKNOD)</code>', '<code>EPERM</code>'], cls: 'bad' } ] })
.p('裝置節點能直接碰硬體，硬體不屬於任何 namespace，所以一定要問初始 user namespace。review 一個把 <code>capable</code> 改成 <code>ns_capable</code> 的 patch 時，要問：呼叫者在自己建的 namespace 裡拿到這個能力後，能不能影響 namespace 外面的任何東西（全域記憶體、硬體、別人的檔案）。')
.conclude('<b>手法：預設用最嚴的檢查，放寬要能指出「被影響的物件歸誰」。</b>', { proof: '<code>user</code> 項目：對應成 uid 0 之後 <code>mknod char device=EPERM</code>。', cite: ['fs/namei.c', 'if ((S_ISCHR(mode) || S_ISBLK(mode)) && !is_whiteout &&'] })

.section('讓檔案擁有者在裡外看起來不同', {
  goal: '用 user namespace 的容器，裡面的 uid 0 在主機上是一個沒有特權的 uid。',
  problem: 'capability 有範圍了，但檔案權限比的是 uid。容器裡的 uid 0 如果就是主機的 uid 0，它能讀寫主機上所有 root 的檔案，前面的努力全白費。' })
.p('kernel 內部只用一種 uid：<code>kuid_t</code>，永遠是初始 namespace 的號碼。namespace 的 uid 只在跨過使用者空間邊界時換算。換算表是 <code>uid_map</code>，一行三個數字：裡面的起點、外面的起點、長度。')
.code({ file: UN, fn: 'kuid_t make_kuid(struct user_namespace *ns, uid_t uid)', focus: { a: 'return KUIDT_INIT(map_id_down(&ns->uid_map, uid));' } })
.p('<code>make_kuid()</code> 是進來的方向，<code>from_kuid()</code> 是出去的方向。查不到對應時，進來回 <code>INVALID_UID</code>；出去用 <code>from_kuid_munged()</code> 會回 overflow uid 65534（<code>nobody</code>）。')
.p('<code>kuid_t</code> 是一個只包一個整數的結構，不是整數別名。這樣把使用者給的 <code>uid_t</code> 直接拿去比較會編不過。')
.p('寫入 <code>0 1000 1</code> 之後，三種情形的結果：')
.fig({ type: 'tree', id: 'map', title: '對得到就換算，對不到就看不出是誰',
  alt: '寫入 0 1000 1 之後，裡面的 0 建檔，主機上的擁有者是 1000。主機的 0 沒有對應，裡面看到 65534。裡面的 1 沒有對應，chown 給它會失敗',
  width: 390, height: 270, legend: '對應表只有一行：0 1000 1，也就是只對應一個號碼。箭頭是換算的方向；綠色有對應，黃色是查不到時的替代號碼，紅色是失敗。',
  items: { h1: { shape: 'text', x: 84, y: 18, label: '裡面的 uid', size: 14 }, h2: { shape: 'text', x: 306, y: 18, label: '主機的 uid', size: 14 },
    a: { shape: 'box', x: 84, y: 62, w: 140, h: 48, label: '0', sub: 'root', tone: 'ok' }, b: { shape: 'box', x: 306, y: 62, w: 140, h: 48, label: '1000', sub: '一般使用者', tone: 'ok' },
    c: { shape: 'box', x: 84, y: 146, w: 140, h: 48, label: '65534', sub: 'nobody', tone: 'warn' }, d: { shape: 'box', x: 306, y: 146, w: 140, h: 48, label: '0', sub: '主機的 root' },
    e: { shape: 'box', x: 84, y: 230, w: 140, h: 48, label: '1' }, f: { shape: 'box', x: 306, y: 230, w: 140, h: 48, label: '沒有對應', sub: 'EINVAL', tone: 'red' } },
  edges: { x: { from: 'a', to: 'b', label: '建檔' }, y: { from: 'd', to: 'c', label: '看擁有者' }, z: { from: 'e', to: 'f', label: 'chown' } } })
.p('外面沒被對應到的擁有者，在裡面一律顯示 65534，所以看不出原本是誰。')
.conclude('<b>手法：內部用一種標準表示法，只在邊界換算，並用型別擋住混用。</b>', { proof: '<code>user</code> 項目：對應前 <code>uid=65534</code>，之後 <code>uid=0</code>；裡面看 <code>/proc/1</code> 的擁有者是 <code>65534</code>；<code>chown</code> 到沒有對應的 uid 1 回 <code>EINVAL</code>。', cite: [UN, 'When there is no mapping defined for the user-namespace uid'] })

.section('防止有人替自己發明身分', {
  goal: '寫 <code>uid_map</code> 只能把自己本來就能控制的 uid 帶進來。',
  problem: '誰能寫這張表，寫什麼內容，就決定了容器裡能變成誰。如果一般使用者能寫 <code>0 0 1</code>，他在裡面就是主機 root 的檔案擁有者。' })
.p('<code>map_write()</code> 的第一道規則是只准寫一次，之後 <code>uid_map</code> 不可變，讀者不用鎖（靠一組 <code>smp_wmb()</code>/<code>smp_rmb()</code>）。第二道：<b>開檔者</b>要對這個新 namespace 有 <code>CAP_SYS_ADMIN</code>。剛 <code>unshare()</code> 完的行程有，從外面寫的建立者也有。第三道是 <code>new_idmap_permitted()</code>：',
  { cite: [UN, '* Adjusting namespace settings requires capabilities on the target.'] })
.code({ file: UN, fn: 'static bool new_idmap_permitted(const struct file *file,', near: 1204, from: 'if ((new_map->nr_extents == 1) && (new_map->extent[0].count == 1) &&', to: 'return false;', toNear: 1243,
  focus: { one: 'if ((new_map->nr_extents == 1) && (new_map->extent[0].count == 1) &&', own: 'if (uid_eq(uid, cred->euid))', sg: 'if (!(ns->flags & USERNS_SETGROUPS_ALLOWED) &&', priv: 'if (ns_capable(ns->parent, cap_setid) &&' } })
.p('第三道裡，沒有特權的路只有一條：<b>一行、長度 1、對應到自己的 euid</b>，而且開檔者的 euid 要等於這個 namespace 的 <code>owner</code>（建立者）。要對應一段範圍，必須在父 namespace 有 <code>CAP_SETUID</code>。常見的做法是靠 setuid 的輔助程式 <code>newuidmap</code> 做這件事。')
.p('<code>uid_map</code> 若對應到父層的 uid 0，還要先過 <code>verify_root_map()</code>：自己寫時，<code>unshare</code> 當時要有 <code>CAP_SETFCAP</code>；由外面寫時，開檔者在父層要有它。所以下面實測的 <code>0 0 1</code>，在這一步就被拒絕。', { cite: [UN, 'static bool verify_root_map(const struct file *file,'] })
.aside('<p>還沒寫 <code>uid_map</code> 就先 <code>exec</code> 一個 shell，再從裡面寫，會卡在第二道。這時 uid 0 還沒有對應，<code>exec</code> 重算 capability 後，新的 shell 沒有 <code>CAP_SYS_ADMIN</code>，寫入回 <code>EPERM</code>。所以要在 <code>exec</code> 之前寫，或由外面的建立者寫。B3 上實測：<code>unshare -U sh</code> 進去後 uid 是 65534、<code>CapEff</code> 全為 0，執行 <code>echo "0 1000 1" > /proc/self/uid_map</code>（1000 是原本的 uid）得到 <code>Operation not permitted</code>，連 root 開的也一樣；改由外面的 root 寫就成功（<code>apps/ch23-lab/uidmap/lab.sh</code>）。Ubuntu 可能另外擋，見下面的附註。</p>', { kind: 'warn', title: '先寫再 exec' })
.p('<code>gid_map</code> 還多一個條件：要先把 <code>/proc/&lt;pid&gt;/setgroups</code> 寫成 <code>deny</code>。man page <code>user_namespaces(7)</code> 說明這是一個安全問題：像 <code>rwx---rwx</code> 這種權限會拒絕某群組的成員，能呼叫 <code>setgroups()</code> 丟掉群組就能繞過它。')
.p('第二、三道都看<b>開檔者</b>的身分。它在開檔當時記在 <code>file-&gt;f_cred</code>。只對應自己的那條路，比的就是開檔者的 euid。對應一段範圍時兩個都查：正在寫入的行程和開檔者都要有 <code>CAP_SETUID</code>。如果只看寫入的行程，就可以開好檔案，交給有特權的行程幫忙寫。寫這類 <code>/proc</code>、<code>/sys</code> 寫入介面時，應該遵守這個做法。')
.aside('<p>user namespace 讓一般使用者能走到很多原本只有 root 走得到的 kernel 路徑（掛載、netfilter 設定等）。有些發行版因此另外限制它，例如 Ubuntu 的 AppArmor 設定 <code>kernel.apparmor_restrict_unprivileged_userns</code>。在那樣的機器上直接跑這支程式，<code>uid_map</code> 會寫不進去。</p>', { kind: 'note' })
.conclude('<b>手法：寫一次就不可變的設定，讀端可以免鎖；權限也要看開檔者。</b>', { proof: '<code>user</code> 項目：寫 <code>0 0 1</code> 回 <code>EPERM</code>；<code>0 1000 1</code> 成功；再寫一次 <code>EPERM</code>；<code>setgroups</code> 沒設 <code>deny</code> 前寫 <code>gid_map</code> 回 <code>EPERM</code>。', cite: [UN, 'Only allow one successful write to the map'] })

.verify('<p><code>apps/ch23-lab/run.sh user</code>：</p><pre>unshare(NEWUSER) as uid 1000=ok\nunmapped: uid=65534 gid=65534 CapEff:\t000001ffffffffff\nsethostname (UTS ns still owned by init userns)=EPERM\nunshare(NEWUTS)=ok sethostname=ok\nmapped: uid=0 gid=0 CapEff:\t000001ffffffffff\nmknod char device=EPERM\nnew file owner seen inside=0</pre><p>這個行程在裡面是 uid 0，能管自己建的 namespace，對主機仍是 uid 1000。</p>')
.next('namespace 決定看得到什麼。下一個問題是能用多少：先要能把行程分組。下回看 cgroup v2 的資料結構。')
.emit();
