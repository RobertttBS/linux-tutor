'use strict';
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一個 bug fix 走到 mainline 與 stable',
  gist: '修正用信寄出去，一路被審查和簽收，先進主線，再抄回舊版本。',
  lanes: ['作者', '審查者與 maintainer', 'stable 團隊'], variant: VARIANT,
  scale: '例子是練習用的 ch25_ring_space() 修正；人名是虛構的，各站的值是示意。',
  notes: ['子系統的作法不同：有的用 pull request、有的要求特定標題前綴。', '安全漏洞走不公開的流程，不在本圖。'] });
const P0 = 'Documentation/process/';
const SP = P0 + 'submitting-patches.rst', PR = P0 + '2.Process.rst', ST = P0 + 'stable-kernel-rules.rst';
code(T, {
  fixes: [SP, 'If your patch fixes a bug in a specific commit', 'Fixes: 的寫法', 22],
  sob: [SP, 'The sign-off is a simple line', 'Signed-off-by 與 DCO', 45],
  gm: ['scripts/get_maintainer.pl', 'foreach my $fix (@fixes) {', 'get_maintainer.pl', 4],
  cp: ['scripts/checkpatch.pl', 'sub ERROR {', 'checkpatch.pl', 10],
  plain: [SP, 'For this reason, all patches should be submitted by e-mail', '用信寄 patch', 8],
  rv: [SP, 'Both Tested-by and Reviewed-by tags, once received', '收到的 tag', 8],
  chain: [SP, 'Any further SoBs', 'SoB 鏈', 6],
  next: [PR, 'The primary tree for next-cycle patch merging', 'linux-next', 8],
  pull: [PR, 'When the merge window opens, top-level maintainers', 'merge window 的 pull', 6],
  cc: [ST, 'To have a patch you submit for mainline inclusion later', 'stable 標記', 12],
  cyc: [ST, 'When the -stable maintainers decide for a review cycle', 'stable review', 22],
}, {
  a: ['fixes', 'use the \'Fixes:\' tag with at least the first 12'],
  b: ['sob', 'Signed-off-by: Random J Developer'],
  c: ['cp', 'our $clean = 0;'],
  d: ['gm', 'vcs_add_commit_signers($fix, "blamed_fixes");'],
  e: ['plain', 'all patches should be submitted by e-mail'],
  f: ['rv', 'should be added by author to the applicable patches'],
  g: ['chain', 'SoB chains should reflect the **real** route'],
  h: ['next', 'linux-next, maintained by'],
  i: ['pull', 'will ask Linus to "pull"'],
  j: ['cc', 'Cc: stable@vger.kernel.org'],
  k: ['cyc', 'The review committee has 48 hours'],
});
T.panel({ id: 'map', type: 'diagram', title: '修改現在在哪', layout: require('./layout') });
const v = {};
const st = (a, lane, short, simple, text, focus, active, set, extra) => {
  Object.assign(v, set || {});
  T.step(a, text, Object.assign({ exec: 'narr', lane, short, simple, P: { map: { focus, active, values: Object.assign({}, v) } } }, extra));
};
T.phase('① 本機');
st('a', 0, '指出元兇', '修好之後，先寫明是哪一次改動弄壞的。', 'commit message 加 <code>Fixes:</code>：12 碼以上的 ID 加標題。', ['me'], [], { me: '+Fixes:' });
st('b', 0, '簽名', '作者簽名，聲明自己有權貢獻這段程式。', '<code>git commit -s</code> 加 <code>Signed-off-by:</code>。只有人能簽；AI 工具不得代加。', ['me'], [], { me: '+Fixes: +SoB(作者)' });
st('c', 0, '自我檢查', '寄出前讓工具和測試先找錯。', '<code>checkpatch.pl</code> 任何回報都讓結束碼非 0。另外要編譯、跑測試。', ['me'], [], { me: '+SoB，檢查過' });
st('d', 0, '找人', '收件人從改到的檔案和被指控的那次改動算出來。', '<code>get_maintainer.pl</code> 讀 patch 路徑查 <code>MAINTAINERS</code>；<code>Fixes:</code> 那個 commit 的簽名者以 <code>blamed_fixes</code> 加入。', ['me'], [], {});
T.phase('② 信件與審查');
st('e', 0, '寄出', '修改本身寫在信裡寄給大家。', '<code>git send-email</code> 把 <code>[PATCH]</code> 寄給 maintainer 和 list，內容是本文不是附件。', ['list'], ['send'], { list: '[PATCH]' });
st('f', 1, '審查', '別人回信提意見或替它背書，作者把背書抄進下一版。', '收到的 <code>Reviewed-by:</code>、<code>Tested-by:</code> 由作者加進下一版（<code>[PATCH v2]</code>）。改動很大時要拿掉舊的。', ['list', 'rev'], ['review', 'fetch'], { rev: 'Reviewed-by', list: '[PATCH v2]' },
  { ask: 'v2 把修法整個換掉了。v1 收到的 Reviewed-by 還要帶著嗎？', answer: '不要。審的是另一份內容；拿掉並在 changelog 說明。', cite: [SP, 'Usually removal of someone'] });
st('g', 1, '收下', '負責人收下修改，也在後面簽名。', 'maintainer 用 <code>git am</code> 套進自己的樹並加上他的 <code>Signed-off-by:</code>。整串 SoB 是這個 patch 實際走過的路。', ['sub'], ['apply'], { sub: '+SoB(maintainer)' });
T.phase('③ 往主線');
st('h', 1, '整合', '在進主線前，先跟其他人的修改合在一起試。', '子系統樹的內容會進 <code>linux-next</code>，衝突在這裡先出現。', ['next'], ['integ'], { next: '已納入' });
st('i', 1, '進主線', '上一層整批拉走，最後由一個人放進主線。', '新功能走 merge window；bug fix 在 rc 期間也會被 pull。可能經過不只一層樹。', ['main'], ['pull'], { main: '有 commit ID' },
  { cite: [PR, 'Over the next six to ten weeks, only patches which fix problems'] });
T.phase('④ 回到舊版本');
st('j', 2, '挑進 stable', '標了記號的修正，進主線後會被抄回舊版本。', '<code>Cc: stable@vger.kernel.org</code> 寫在簽名區。前提是修正已在 mainline，且符合 stable 規則（例如不超過 100 行）。', ['stable', 'main'], ['back'], { stable: '排入佇列' },
  { cite: [ST, 'It cannot be bigger than 100 lines, with context.'], ask: '只寫了 Fixes:、沒寫 Cc: stable。保證會進 stable 嗎？', answer: '不保證。文件說要進 stable 的 patch 仍應加 Cc: stable。' });
st('k', 2, '發行', '舊版本的維護者再審一輪，然後發新的小版本。', 'review 委員有 48 小時 ACK 或 NAK；之後出 rc 給人測，再發 <code>X.Y.Z</code>。', ['stable'], [], { stable: 'X.Y.Z' });
T.emit(path.join(__dirname, 'overview.html'));
