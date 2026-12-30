// Pointer rewiring: positions stay fixed while pointers change, then everything moves at once.
module.exports = {
  title: '兩個紅節點相連，怎麼用一次左旋修好',
  alt: '紅黑樹左旋：G 下降到左邊，P 上升成為子樹的根，P 原本的左子樹 T 改掛到 G 右邊',
  width: 390, height: 320,
  legend: '圓是節點，三角形是整棵子樹（樹根是黑色）。N 的子樹省略。程式碼省略 WRITE_ONCE。',
  code: { cite: 'lib/rbtree.c', lines: [
    'gparent->rb_right = tmp;   /* tmp = T */',
    'parent->rb_left = gparent;',
    '__rb_rotate_set_parents(gparent, parent, root, RB_RED);' ] },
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
};
