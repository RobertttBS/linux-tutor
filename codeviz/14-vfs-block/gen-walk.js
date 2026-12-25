'use strict';
const path = require('path');
const { trace, find, VARIANT } = require('./project');
const F = 'fs/namei.c';
const fnl = t => find(F, t);
const s = {
  link: fnl('static int link_path_walk(const char *name, struct nameidata *nd)'),
  fast: fnl('static struct dentry *lookup_fast(struct nameidata *nd)'),
  unl: fnl('static bool try_to_unlazy(struct nameidata *nd)'),
  slow: fnl('static struct dentry *__lookup_slow(const struct qstr *name,'),
  step: fnl('static __always_inline const char *step_into(struct nameidata *nd, int flags,'),
  comp: fnl('static int complete_walk(struct nameidata *nd)'),
  slowp: fnl('static noinline const char *step_into_slowpath(struct nameidata *nd, int flags,'),
  lopen: fnl('static const char *open_last_lookups(struct nameidata *nd,'),
  open: fnl('struct file *do_file_open(int dfd, struct filename *pathname,'),
};
const T = trace({ kind: 'detail', title: '開 /mnt/a/b/c/data：RCU-walk 走到沒快取時換軌',
  gist: '能只讀不寫就只讀不寫；讀不到時把手上的位置轉成有保護的，改走可以睡覺的路。',
  variant: VARIANT, scale: '玩具 dcache：只畫路徑上的 6 個 dentry；序號、reference 數值是示意。',
  notes: ['第一輪：清掉快取後（實驗量到的順序）。第二輪：全部在快取。第三輪：走到一半被 rename，是依原始碼推演的情況，沒有實測。', '標「實跑」的步驟對應實驗量到的函式呼叫。標「敘述」的步驟是讀原始碼補上的細步，沒有量。', '省略權限檢查的細節、symlink；掛載點只畫成一個節點。'],
  model: 'd_seq 不符與 -ECHILD 的重試依 fs/namei.c 推演（第三輪）', up: { href: 'overview.html', label: '回總覽' } });
T.fn('link', { file: F, name: 'link_path_walk()', start: s.link });
T.fn('fast', { file: F, name: 'lookup_fast()', start: s.fast });
T.fn('unl', { file: F, name: 'try_to_unlazy()', start: s.unl });
T.fn('slow', { file: F, name: '__lookup_slow()', start: s.slow });
T.fn('step', { file: F, name: 'step_into()', start: s.step });
T.fn('comp', { file: F, name: 'complete_walk()', start: s.comp });
T.fn('slowp', { file: F, name: 'step_into_slowpath()', start: s.slowp });
T.fn('lopen', { file: F, name: 'open_last_lookups()', start: s.lopen });
T.fn('open', { file: F, name: 'do_file_open()', start: s.open });
const A = (fn, start, text) => [fn, find(F, text, start), text];
T.anchors({
  cross: ['slowp', find(F, 'err = handle_mounts(nd, dentry, &path);'), 'err = handle_mounts(nd, dentry, &path);'],
  lopen: A('lopen', s.lopen, 'dentry = lookup_open(nd, file, op);'),
  comp1: A('link', s.link, 'link = walk_component(nd, WALK_MORE);'),
  rcu: A('fast', s.fast, 'dentry = __d_lookup_rcu(parent, &nd->last, &nd->next_seq);'),
  miss: A('fast', s.fast, 'return NULL;'),
  ref: A('fast', s.fast, 'dentry = __d_lookup(parent, &nd->last);'),
  leg: A('unl', s.unl, 'if (unlikely(!legitimize_path(nd, &nd->path, nd->seq)))'),
  alloc: A('slow', s.slow, 'dentry = d_alloc_parallel(dir, name);'),
  look: A('slow', s.slow, 'old = inode->i_op->lookup(inode, dentry, flags);'),
  step: A('step', s.step, 'if (read_seqcount_retry(&dentry->d_seq, nd->next_seq))'),
  inode: A('step', s.step, 'struct inode *inode = dentry->d_inode;'),
  adv: A('step', s.step, 'nd->path.dentry = dentry;'),
  mntadv: A('slowp', s.slowp, 'nd->path = path;'),
  done: A('comp', s.comp, 'if (!try_to_unlazy(nd))'),
  donecond: A('comp', s.comp, 'if (nd->flags & LOOKUP_RCU) {'),
  rcuopen: A('open', s.open, 'filp = path_openat(&nd, op, flags | LOOKUP_RCU);'),
  retry: A('open', s.open, 'filp = path_openat(&nd, op, flags);'),
});
// 6 個 dentry 橫排在 390px 看不到目前位置，所以一列一個，由上到下就是父到子
T.panel({ id: 'tree', type: 'grid', title: 'dentry cache（路徑上）', legend: '由上到下是父到子。黃色：目前位置（nd->path）。藍色：這一步查到或改到的 dentry，還沒走過去。' });
T.panel({ id: 'nd', type: 'kv', title: '走訪中的狀態（nameidata）' });

const st = { cache: new Set(['/', 'mnt']), mode: 'RCU', at: '/', seq: { '/': 4, mnt: 2, a: 6, b: 2, c: 8, data: 2 }, next: null, ref: {}, renamed: false };
const chain = ['/', 'mnt', 'a', 'b', 'c', 'data'];
function snap(hot) {
  const rows = chain.map(n => {
    const h = n === 'b' && st.renamed ? 'x（原 b）' : n;
    if (!st.cache.has(n)) return { h, c: [['—', 'ff'], ['—', 'ff'], ['不在快取', 'ff']] };
    const cls = n === st.at ? 'need' : n === hot ? 'moved' : 'home';
    return { h, c: [[String(st.seq[n]), cls], [st.ref[n] ? '+1' : '原值', cls], [n === st.at ? '← nd->path' : '', cls]] };
  });
  return { tree: { cols: ['d_seq', 'count', '目前位置'], rows },
    nd: { '模式': st.mode === 'RCU' ? 'RCU-walk（LOOKUP_RCU）' : 'ref-walk', '目前位置': st.at, '記下的 seq': st.mode === 'RCU' ? st.seq[st.at] : '不用（持 reference）', '查到、還沒前進（next_seq）': st.mode === 'RCU' && st.next ? st.next + '：' + st.nseq : '—', '持有 reference': Object.keys(st.ref).filter(k => st.ref[k]).join(', ') || '無' } };
}
const step = (anchor, text, o = {}) => T.step(anchor, text, { exec: o.exec || 'run', short: o.short, simple: o.simple, deep: o.deep, cite: o.cite, ask: o.ask, answer: o.answer, P: snap(o.hot) });
function go(n) { st.at = n; st.next = null; }
function found(n) { st.next = n; st.nseq = st.seq[n]; }   // 查到並記下序號；驗過才 go()

T.phase('① 冷快取');
step('rcuopen', '<code>do_file_open()</code> 先用 <code>LOOKUP_RCU</code> 走。這時快取裡只有 <code>/</code> 和掛載點 <code>mnt</code>。', { short: '起點', simple: '一層一層把名字查成目錄項目，先試最便宜的走法。' });
found('mnt');
step('rcu', '查 <code>mnt</code>：<code>__d_lookup_rcu()</code> 命中，把它的序號記進 <code>nd->next_seq</code>，沒有寫任何共享資料。目前位置還是 <code>/</code>。', { short: 'mnt 命中', simple: '快取裡有，先抄下版本號，人還沒走過去。', hot: 'mnt' });
step('cross', '<code>mnt</code> 是掛載點，<code>step_into()</code> 走慢分支。<code>handle_mounts()</code> 換到掛上去的檔案系統根目錄，<code>next_seq</code> 也改記那個根目錄的序號（圖上和 <code>mnt</code> 畫成同一個）。', { exec: 'narr', short: '跨掛載點', simple: '這裡掛著另一個檔案系統，換到它的根目錄。', hot: 'mnt' });
go('mnt');
step('mntadv', '讀出 <code>d_inode</code>，再用 <code>read_seqcount_retry()</code> 重驗序號。沒變，才把 <code>nd->path</code> 移過去。', { exec: 'narr', short: '前進', simple: '確認沒人改過，才走過去。' });
step('rcu', '查 <code>a</code>：雜湊表裡沒有。', { short: 'a 沒中', simple: '快取沒有，要去問檔案系統，但現在不能睡。', ask: 'RCU-walk 裡快取沒命中，能直接呼叫 ext4 的 lookup 嗎？', answer: '不能。讀磁碟會睡眠，而 RCU read lock 裡不能睡。要先離開 RCU-walk。' });
st.mode = 'REF'; st.ref.mnt = true;
step('leg', '<code>try_to_unlazy()</code> 替目前位置加 reference，再比對序號；成功就 <code>leave_rcu()</code>。絕對路徑時也替根目錄加 reference，圖上省略。已經走過的部分不必重走。', { short: '換軌', simple: '把手上的位置抓牢，然後換走可以睡覺的路。', hot: 'mnt', cite: [F, 'if (unlikely(!lockref_get_not_dead(&path->dentry->d_lockref))) {'] });
step('miss', '<code>lookup_fast()</code> 回傳 <code>NULL</code>，<code>walk_component()</code> 接著呼叫 <code>lookup_slow()</code>。', { short: '回 NULL', simple: '告訴上層：要走慢路。' });
st.cache.add('a');
step('alloc', '<code>d_alloc_parallel()</code> 掛上一個「查找中」的 dentry。同名的其他查找會等它。', { exec: 'narr', short: '佔位', simple: '先放一塊牌子：這個名字我在查。', hot: 'a' });
step('look', '呼叫 <code>ext4_lookup()</code> 讀目錄，把 inode 接到 dentry 上。', { short: '問檔案系統', simple: '檔案系統讀目錄，給出答案。', hot: 'a' });
go('a'); st.ref.a = true; st.ref.mnt = false;
step('comp1', '走到 <code>a</code>。現在是 ref-walk，位置靠 reference 保護。', { exec: 'narr', short: '到 a', simple: '前進一層，手上握著它。', hot: 'a' });
for (const n of ['b', 'c']) {
  st.cache.add(n);
  const prev = st.at;
  step('look', `查 <code>${n}</code>：ref-walk 裡沒命中，同樣走 <code>lookup_slow()</code> → <code>ext4_lookup()</code>。`, { short: `查 ${n}`, simple: '同一套再做一次。', hot: n });
  go(n); st.ref[n] = true; st.ref[prev] = false;   // 查到之後，step_into() 才前進
}
st.cache.add('data');
step('lopen', '最後一個成分由 <code>open_last_lookups()</code> 處理：<code>lookup_fast</code> 沒中，改走 <code>lookup_open()</code> → <code>ext4_lookup()</code>。', { short: '查 data', simple: '最後一個名字由開檔的程式自己查。', hot: 'data' });
go('data'); st.ref.data = true; st.ref.c = false;
step('donecond', '<code>complete_walk()</code>：<code>LOOKUP_RCU</code> 已經清掉，這個分支不執行，不用再換。開檔成功。', { short: '冷：完成', simple: '走到了，結果已經握在手上。' });

T.phase('② 全部在快取');
st.mode = 'RCU'; st.ref = {}; go('/');
step('rcuopen', '第二次開同一個檔案，重新從 <code>/</code> 用 RCU-walk 開始。', { short: '重來', simple: '這次快取是滿的。' });
go('mnt');
step('mntadv', '<code>mnt</code> 命中，跨掛載點，驗過才前進。和第一輪一樣。', { exec: 'narr', short: '到 mnt', simple: '讀一下、確認、走過去。' });
// 用 a 把一步拆開看：查到 → 記序號 → 讀欄位 → 重驗 → 才前進
found('a');
step('rcu', '接下來把一步拆開看。查到 <code>a</code>，序號記進 <code>next_seq</code>。目前位置還是 <code>mnt</code>。', { short: '查到 a', simple: '找到了，先抄下版本號。', hot: 'a', deep: '<code>lookup_fast()</code> 接著也重驗父目錄 <code>mnt</code> 的 <code>d_seq</code>，確認查的期間父目錄沒變。', cite: [F, 'if (read_seqcount_retry(&parent->d_seq, nd->seq))'] });
step('inode', '<code>step_into()</code> 讀欄位：取出 <code>a</code> 的 <code>d_inode</code>。這時還不能相信它。', { exec: 'narr', short: '讀欄位', simple: '先讀，等一下再確認。', hot: 'a' });
step('step', '重驗：<code>a</code> 現在的 <code>d_seq</code> 和 <code>next_seq</code> 相同，剛才讀到的才算數。', { exec: 'narr', short: '重驗', simple: '版本號沒變，讀到的是真的。', hot: 'a' });
go('a');
step('adv', '驗過才前進：<code>nd->path.dentry</code> 改成 <code>a</code>，<code>next_seq</code> 變成 <code>nd->seq</code>。', { exec: 'narr', short: '到 a', simple: '確認完才走過去。' });
for (const n of ['b', 'c', 'data']) { go(n); step('adv', `<code>${n}</code> 也一樣：查到、記序號、讀欄位、重驗，驗過才前進。不寫 <code>count</code>。`, { exec: 'narr', short: `到 ${n}`, simple: '同樣的一步再做一次。' }); }
st.ref.data = true; st.mode = 'REF';
step('done', '最後 <code>complete_walk()</code> 呼叫 <code>try_to_unlazy()</code>，只替終點加引用計數。', { short: '暖：完成', simple: '只有最後要交出去的那個才抓牢。', ask: '暖快取走 5 層，寫了幾次引用計數？', answer: '只有終點一次（面板上只有 data 是 +1）。中間的目錄完全沒寫。' });

T.phase('③ 走到一半被改名（推演）');
st.mode = 'RCU'; st.ref = {}; go('a');
step('adv', '再開一次。走到 <code>a</code>，準備查 <code>b</code>。', { exec: 'model', short: '走到 a', simple: '又從快的路開始。' });
found('b');
step('rcu', '<code>__d_lookup_rcu()</code> 查到 <code>b</code>，把它的 <code>d_seq</code>（2）記進 <code>nd->next_seq</code>。還沒驗證。', { exec: 'model', short: '查到 b', simple: '找到了，順手抄下版本號。', hot: 'b' });
st.seq.b += 2; st.renamed = true;
step('rcu', '這時另一顆 CPU 執行 <code>rename("/mnt/a/b", "/mnt/a/x")</code>。<code>d_move()</code> 改這個 dentry 的名字，<code>d_seq</code> 跟著遞增。', { exec: 'model', short: '被改名', simple: '讀者手上的東西被別人改了。', hot: 'b', cite: ['fs/dcache.c', 'write_seqcount_begin(&dentry->d_seq);', 3291] });
step('step', '<code>step_into()</code> 用 <code>read_seqcount_retry()</code> 比 <code>next_seq</code> 和現在的 <code>d_seq</code>。不符，回 <code>-ECHILD</code>。', { exec: 'model', short: '序號不符', simple: '讀到的東西過期了，全部作廢。', hot: 'b' });
st.mode = 'REF'; go('/');
step('retry', '<code>do_file_open()</code> 看到 <code>-ECHILD</code>，整條路徑改用 ref-walk 重走。', { exec: 'model', short: '重走', simple: '換成會加鎖的走法，從頭再來。', deep: '若 ref-walk 回 <code>-ESTALE</code>，再加 <code>LOOKUP_REVAL</code> 走第三次。' });
go('a'); st.ref.a = true;
step('ref', '重走到 <code>a</code>，查名字 <code>b</code>。那個 dentry 現在叫 <code>x</code>，<code>__d_lookup()</code> 找不到。', { exec: 'model', short: '查不到 b', simple: '舊名字已經不在了。' });
step('look', '<code>lookup_slow()</code> 問 ext4，目錄裡沒有 <code>b</code>。這次 <code>open()</code> 回 <code>-ENOENT</code>（沒帶 <code>O_CREAT</code>）。', { exec: 'model', short: '回 ENOENT', simple: '結果是改名之後的世界：沒有這個檔案。' });
T.emit(path.join(__dirname, 'walk.html'));
