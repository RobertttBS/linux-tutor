'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const RB = 'include/linux/rbtree.h';
const TY = 'include/linux/rbtree_types.h';
const AUG = 'include/linux/rbtree_augmented.h';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('上回說到，<code>hlist</code> 讓 hash bucket 只花一個指標。hash table 用鍵找得快，但鍵之間沒有順序。要「最早到期的 timer」這種查詢，得用有序的結構。')

.section('讓樹不認識鍵也能保持平衡', {
  goal: '同一份平衡程式能排任何型別的物件，比較方式由使用者決定。',
  problem: '紅黑樹插入分兩件事：先依鍵找到位置，再旋轉、變色。只有第一件事需要知道鍵。C 沒有泛型；如果讓函式庫收一個比較函式指標，每一層比較都多一次間接呼叫。' })
.p('節點一樣嵌在物件裡。它只有三個欄位，沒有鍵：')
.code({ file: TY, fn: 'struct rb_node {', focus: { pc: { has: 'unsigned long  __rb_parent_color;', refs: ['n-pc'] } } })
.p('函式庫只負責第二件事。<b>找位置的迴圈由使用者寫</b>，找到後呼叫兩個函式：')
.code({ file: RB, fn: 'static inline void rb_link_node(struct rb_node *node, struct rb_node *parent,', focus: { a: 'node->__rb_parent_color = (unsigned long)parent;', b: '*rb_link = node;' } })
.p('<code>rb_link_node()</code> 把新節點掛到空位上，之後呼叫 <code>rb_insert_color()</code> 重新平衡。不想自己寫迴圈就用 <code>rb_add()</code>，你只給一個 <code>less</code>。它呼叫下面的 <code>__rb_add()</code>，<code>linkop</code> 傳一個不做事的函式；第 3 節的 linked 版才用到 <code>linkop</code>：')
.code({ file: RB, fn: '__rb_add(struct rb_node *node, struct rb_root *tree,', focus: { less: 'if (less(node, parent))', link: 'rb_link_node(node, parent, link);', col: 'rb_insert_color(node, tree);' } })
.p('<code>rb_insert_color()</code> 用變色和旋轉把樹修好。下圖是其中一種要旋轉的情況，看三件事：哪個指標先改、中間哪一刻有節點走不到、最後左右順序有沒有變。')
.fig({ type: 'anim', id: 'rot',
  title: '兩個紅節點相連，怎麼用一次左旋修好',
  alt: '紅黑樹左旋：G 下降到左邊，P 上升成為子樹的根，P 原本的左子樹 T 改掛到 G 右邊',
  width: 390, height: 320,
  legend: '圓是節點，三角形是整棵子樹（可能是空的；不空時樹根是黑色）。N 的子樹和 parent 指標的更新省略。程式碼省略 WRITE_ONCE。',
  code: { cite: 'lib/rbtree.c', lines: [
    'gparent->rb_right = tmp;   /* tmp = T */',
    'parent->rb_left = gparent;',
    '__rb_rotate_set_parents(gparent, parent, root, RB_RED);' ],
    src: [ 'WRITE_ONCE(gparent->rb_right, tmp); /* == parent->rb_left */', 'WRITE_ONCE(parent->rb_left, gparent);', null ] },
  items: {
    top: { shape: 'text', x: 160, y: 16, label: '上層', size: 14 },
    G: { shape: 'circle', x: 160, y: 84, label: 'G', tone: 'black' },
    U: { shape: 'tri', x: 50, y: 180, label: 'U' },
    P: { shape: 'circle', x: 260, y: 174, label: 'P', tone: 'red' },
    T: { shape: 'tri', x: 190, y: 280, label: 'T' },
    N: { shape: 'circle', x: 340, y: 274, label: 'N', tone: 'red' } },
  edges: {
    'top-G': { from: 'top', to: 'G' }, 'top-P': { from: 'top', to: 'P' },
    'G-U': { from: 'G', to: 'U' }, 'G-P': { from: 'G', to: 'P' }, 'G-T': { from: 'G', to: 'T' },
    'P-T': { from: 'P', to: 'T' }, 'P-G': { from: 'P', to: 'G' }, 'P-N': { from: 'P', to: 'N' } },
  hidden: ['top-P', 'G-T', 'P-G'],
  steps: [
    { say: 'P 和 N 都是紅色，違反「紅節點的子節點必須是黑色」。T 的鍵介於 G 和 P 之間。', hot: ['P-N'] },
    { say: 'G 的右邊改指 T。這一刻，從上層往下走已經走不到 P 和 N。', line: 0, show: ['G-T'], hide: ['G-P'], hot: ['G-T'] },
    { say: 'P 的左邊改指 G。子樹都掛到新位置了，但上層仍指向 G。', line: 1, show: ['P-G'], hide: ['P-T'], hot: ['P-G'] },
    { say: '上層改指 P，P 變黑、G 變紅。由左到右仍是 U、G、T、P、N，排序沒有變。', line: 2,
      show: ['top-P'], hide: ['top-G'], hot: ['top-P'],
      set: { top: { x: 260 }, P: { x: 260, y: 84, tone: 'black' }, G: { x: 150, y: 174, tone: 'red' },
             U: { x: 80, y: 280 }, T: { x: 220, y: 280 }, N: { x: 350, y: 174 } } } ],
})
.p('從頭到尾只改了指標和顏色，沒有讀過任何一個鍵。所以這段程式可以放在函式庫裡，給所有型別共用。')
.p('再回到上面的 <code>__rb_add()</code>。它是 <code>__always_inline</code>。呼叫端傳的 <code>less</code> 是編譯期已知的函式，編譯器能把它展開進迴圈，沒有函式指標呼叫。文件說得很直接：使用者自己寫搜尋和插入，不用比較 callback。',
  { cite: ['Documentation/core-api/rbtree.rst', 'users are expected to write their own tree search and insert functions'] })
.p('timer 佇列就是一個使用者。鍵是到期時間：')
.code({ file: 'lib/timerqueue.c', fn: 'static inline bool __timerqueue_less(', focus: { k: 'return __node_2_tq(a)->expires < __node_2_tq(b)->expires;' } })
.fig({ type: 'struct', id: 'node', name: 'struct rb_node（嵌在物件裡）', fields: [
  { id: 'n-pc', name: '__rb_parent_color', type: 'unsigned long', note: 'parent 指標加顏色', cls: 'hot' },
  { id: 'n-r', name: 'rb_right', type: 'rb_node *' }, { id: 'n-l', name: 'rb_left', type: 'rb_node *' } ], caption: '鍵在外面的物件裡，用 container_of 取。' })
.conclude('<b>手法：函式庫只做跟型別無關的部分（旋轉、變色），跟型別有關的部分（比較）用 inline 讓使用者填。</b>',
  { proof: '<code>sizeof(struct rb_node)=24</code>（module <code>apps/ch02-lab</code> 印出），三個指標大小，沒有鍵。' })

.section('讓顏色不多花任何記憶體', {
  goal: '每個節點記得自己是紅是黑，節點仍是三個機器字。',
  problem: '顏色只要 1 bit，但加一個欄位會因為對齊吃掉 8 位元組。三個指標裡有沒有一直是 0 的 bit？' })
.p('節點有 <code>aligned(sizeof(long))</code>，位址的最低幾個 bit 一定是 0。parent 指標的 bit 0 就拿來放顏色：0 是紅，1 是黑。')
.code({ file: AUG, fn: '#define	RB_RED', from: '#define	RB_RED', to: '#define __rb_color(pc)     ((pc) & 1)', title: '顏色編碼', focus: { red: '#define	RB_RED		0', blk: '#define	RB_BLACK	1', par: '#define __rb_parent(pc)    ((struct rb_node *)(pc & ~3))' } })
.p('取 parent 要把低 2 位清掉。所以<b>不能直接把 <code>__rb_parent_color</code> 當指標用</b>，使用者一律用 <code>rb_parent()</code>。')
.p('看右邊兩格：parent 位址用不到的低位，拿一個來放顏色。')
.fig({ type: 'tree', id: 'word',
  title: '一個 64-bit 欄位，放了位址和顏色',
  alt: '__rb_parent_color 由左到右分成三段：bit 63 到 2 是 parent 的位址，bit 1 沒用，bit 0 是顏色，0 紅 1 黑',
  width: 390, height: 150,
  legend: '左邊是高位元。寬度不按比例。',
  items: {
    nm: { shape: 'text', x: 10, y: 16, label: '__rb_parent_color', size: 14, anchor: 'start' },
    ptr: { shape: 'box', x: 125, y: 62, w: 230, h: 48, label: 'parent 的位址', tone: 'accent' },
    x: { shape: 'box', x: 275, y: 62, w: 62, h: 48, label: '沒用', tone: 'mute' },
    c: { shape: 'box', x: 343, y: 62, w: 66, h: 48, label: '顏色', tone: 'warn' },
    bp: { shape: 'text', x: 125, y: 102, label: 'bit 63…2', size: 14 },
    bx: { shape: 'text', x: 275, y: 102, label: 'bit 1', size: 14 },
    bc: { shape: 'text', x: 343, y: 102, label: 'bit 0', size: 14 },
    cv: { shape: 'text', x: 343, y: 128, label: '0 紅、1 黑', size: 14 } },
  edges: {} })
.p('這兩個 bit 在位址裡本來就是 0，清掉它們就得到完整的 parent 位址，沒有丟掉任何東西。')
.aside(`<p>同一個欄位還表示「不在任何樹上」：<code>RB_CLEAR_NODE()</code> 把它寫成節點自己的位址。刪除後想用 <code>RB_EMPTY_NODE()</code> 判斷，必須自己呼叫 <code>RB_CLEAR_NODE()</code>，<code>rb_erase()</code> 不會幫你寫。<code>timerqueue_del()</code> 就是這樣做。</p>`, { kind: 'warn' })
.conclude(`<b>手法：利用對齊，把旗標藏在指標的低位</b>（${r('word-c', 'bit 0')} 放顏色）。`,
  { proof: 'module 印出樹根的 <code>__rb_parent_color=1</code>：parent 是 NULL，顏色是黑。', cite: [TY, '} __attribute__((aligned(sizeof(long))));'] })

.section('讓取最小值不用每次往下走', {
  goal: '拿到最小的物件只要讀一個指標。',
  problem: '排程器和 timer 最常問的是「下一個是誰」，也就是最左邊的節點。<code>rb_first()</code> 每次都要從樹根一路往左，每層可能是一次 cache miss。' })
.p('在樹根旁邊多放一個指標：')
.code({ file: TY, fn: 'struct rb_root_cached {', focus: { l: 'struct rb_node *rb_leftmost;' } })
.p('插入時「一路都往左走」就代表新節點是最小值。刪除時如果刪的是它，先找下一個：')
.code({ file: RB, fn: 'rb_erase_cached(struct rb_node *node, struct rb_root_cached *root)', focus: { n: 'leftmost = root->rb_leftmost = rb_next(node);', e: 'rb_erase(node, &root->rb_root);' } })
.p('不快取最右邊，是因為多佔空間而用得到的人少。',
  { cite: [TY, 'We do not cache the rightmost node based on footprint'] })
.aside('<p><b>常見錯法：</b>樹用 <code>rb_root_cached</code>，卻呼叫 <code>rb_erase()</code> 而不是 <code>rb_erase_cached()</code>。刪的剛好是最左邊的節點時，<code>rb_leftmost</code> 不會更新，指到已經拿掉的節點。cached 和一般的函式不能混用。</p>', { kind: 'warn' })
.p('7.4 還有第三種根：<code>rb_root_linked</code>。節點型別多兩個指標 <code>prev</code>、<code>next</code>，插入時順手維護一條照順序的串列。拿下一個不必在樹裡走：')
.code({ file: RB, fn: 'rb_link_linked_node(struct rb_node *node, struct rb_node *parent, struct rb_node **link)', focus: { left: 'if (link == &parent->rb_left) {' } })
.p('新節點掛在 parent 左邊，順序上就緊接在 parent 之前，不需要搜尋鄰居。hrtimer 的佇列用的就是這種節點。',
  { cite: ['include/linux/hrtimer_types.h', 'struct timerqueue_linked_node'] })
.fig({ type: 'table', id: 'var', title: '三種根', cols: ['根', '取最小值', '取下一個', '每個節點'], rows: [
  { cells: ['<code>rb_root</code>', 'O(log n)', '<code>rb_next()</code>，走樹', '24 B'] },
  { cells: ['<code>rb_root_cached</code>', 'O(1)', '<code>rb_next()</code>，走樹', '24 B'], cls: 'ok' },
  { cells: ['<code>rb_root_linked</code>', 'O(1)', 'O(1)', '40 B'], cls: 'ok' } ] })
.conclude('<b>手法：常問的答案就快取起來，在每個改動點同步更新。</b>',
  { proof: 'module 印出 <code>sizeof(rb_node)=24</code>、<code>sizeof(rb_node_linked)=40</code>；<code>rb_first_cached()</code> 直接得到 <code>key=0</code>。' })

.section('讓子樹的摘要跟著樹一起維護', {
  goal: '不用掃整棵子樹，就知道裡面有沒有想要的物件。',
  problem: 'fair 排程器的樹按 deadline 排序。挑下一個 task 時要找「有資格執行、而且 deadline 最早」的那個。資格看的是 <code>vruntime</code>，不是排序鍵。只靠排序鍵，只能一個個檢查。' })
.p('做法是在每個節點多記一個摘要：<b>整棵子樹裡最小的 <code>vruntime</code></b>。摘要可以只由自己和兩個子節點算出來，這種樹叫 augmented rbtree。使用者用一個巨集宣告摘要怎麼合併：')
.code({ file: 'kernel/sched/fair.c', fn: 'RB_DECLARE_CALLBACKS(static, min_vruntime_cb,', end: 'RB_AUG(slice, max_slice, max));',
  focus: { v: 'RB_AUG(vruntime, min_vruntime, __min_vruntime),' } })
.p('插入時用 <code>rb_add_augmented_cached()</code>。往下找位置的路上，把新節點的值併進每個經過的祖先；旋轉時 callback 修正被旋轉的兩個節點。')
.code({ file: AUG, fn: 'rb_add_augmented_cached(struct rb_node *node, struct rb_root_cached *tree,', from: 'while (*link) {', to: 'rb_insert_augmented_cached(node, tree, leftmost, augment);',
  focus: { m: 'augment->merge(parent, node);', i: 'rb_insert_augmented_cached(node, tree, leftmost, augment);' } })
.p('挑 task 時就能剪枝：左子樹的最小 <code>vruntime</code> 都沒資格，整棵左子樹直接跳過。')
.code({ file: 'kernel/sched/fair.c', fn: 'static struct sched_entity *pick_eevdf(', from: 'while (node) {', to: 'node = node->rb_right;', title: 'pick_eevdf()（節錄：往下找的迴圈）',
  focus: { p: '__node_2_se(left)->min_vruntime)) {' } })
.p('下圖假設平均是 50，<code>vruntime</code> 不超過 50 才有資格。從樹根往下走，看左邊三個節點為什麼不用逐一檢查。')
.fig({ type: 'tree', id: 'prune',
  title: '看一個數字，就跳過整棵左子樹',
  alt: '七個節點的樹。根的左子樹 min 65，超過平均 50，三個節點全部跳過；往右到 D60，再往左到 D50，D50 有資格，選它',
  width: 390, height: 310,
  legend: 'D 是 deadline（排序鍵），v 是自己的 vruntime，min 是整棵子樹最小的 v。要選有資格（v ≤ 50）裡 D 最小的，所以左邊有人合格就先往左。數字是編的，權重都相同，平均只算圖中 7 個；實際上正在執行的 task 也會算進去。進迴圈前會先看最左邊的節點（這裡 D10 沒資格）。',
  items: {
    r: { shape: 'box', x: 195, y: 32, w: 88, h: 48, label: 'D40 v55', sub: 'min 10', tone: 'accent' },
    l: { shape: 'box', x: 95, y: 142, w: 88, h: 48, label: 'D20 v75', sub: 'min 65', tone: 'mute' },
    g: { shape: 'box', x: 295, y: 142, w: 88, h: 48, label: 'D60 v45', sub: 'min 10', tone: 'accent' },
    a: { shape: 'box', x: 48, y: 242, w: 88, h: 48, label: 'D10 v70', sub: 'min 70', tone: 'mute' },
    b: { shape: 'box', x: 142, y: 242, w: 88, h: 48, label: 'D30 v65', sub: 'min 65', tone: 'mute' },
    c: { shape: 'box', x: 248, y: 242, w: 88, h: 48, label: 'D50 v30', sub: 'min 30', tone: 'ok' },
    d: { shape: 'box', x: 342, y: 242, w: 88, h: 48, label: 'D70 v10', sub: 'min 10', tone: 'plain' },
    tl: { shape: 'text', x: 72, y: 84, label: 'min 65 > 50，跳過', size: 14 },
    tr: { shape: 'text', x: 320, y: 84, label: 'v55 > 50，往右', size: 14 },
    tg: { shape: 'text', x: 198, y: 190, label: 'min 30 ≤ 50，往左', size: 14 },
    tc: { shape: 'text', x: 248, y: 288, label: 'v30 ≤ 50，選它', size: 14 },
    ts: { shape: 'text', x: 95, y: 288, label: '不用逐一檢查', size: 14 } },
  edges: {
    rl: { from: 'r', to: 'l', dashed: true }, rg: { from: 'r', to: 'g' },
    la: { from: 'l', to: 'a', dashed: true }, lb: { from: 'l', to: 'b', dashed: true },
    gc: { from: 'g', to: 'c' }, gd: { from: 'g', to: 'd', dashed: true } },
  hot: ['rg', 'gc'] })
.p('左子樹的 <code>min</code> 是 65，裡面每個節點都至少是 65，所以看這一個數字就夠了。D70 也有資格，但 deadline 比 D50 晚，所以不選。')
.aside('<p><b>改這類程式要守的不變量：</b>每個節點的摘要等於「自己的值」和兩個子節點摘要合併的結果。節點在樹上時如果改了它的值，要呼叫 <code>augment-&gt;propagate()</code> 往上修，或者先拿出來、改完再插回去。</p><p><b>鎖：</b>rbtree 本身不管鎖，由使用者負責。不拿鎖走訪可能漏掉整棵子樹。</p>', { kind: 'warn' })
.p('逐步頁面用 6 個節點示範插入和旋轉時摘要怎麼變。', { walk: { href: '../../codeviz/02-data-structures/augmented-insert.html', label: '逐步看 augmented rbtree 插入' } })
.conclude('<b>手法：把「子樹裡有沒有」變成節點上的一個欄位</b>，讓搜尋可以剪掉整棵子樹。',
  { proof: 'module 用同一套巨集宣告「子樹最大鍵」，插入 0…1023 後樹根的摘要是 <code>1023</code>。', cite: ['kernel/sched/fair.c', 'se->min_vruntime = min(se->vruntime, se->{left,right}->min_vruntime)'] })

.verify('<p>在 <code>B1</code> 載入 <code>apps/ch02-lab</code>（依序插入 0…1023）：</p>' +
  '<pre>ch02 sizeof rb_node=24 rb_node_linked=40 xa_node=576 maple_node=256\nch02 rbtree depth=18 root_key=255 leftmost_key=0 root_subtree_max=1023\nch02 rbtree root parent_color=1</pre>' +
  '<p>依序插入是二元搜尋樹的最壞情況，普通 BST 深度會是 1024。紅黑樹只有 18。最小值由 <code>rb_first_cached()</code> 直接取得。樹根的摘要值等於全樹最大鍵。</p>')
.next('rbtree 靠比較鍵決定左右。如果鍵本身就是整數索引，例如檔案第幾頁，可以連比較都省掉。下回看 XArray。')
.emit();
