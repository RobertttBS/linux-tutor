// 在瀏覽器頁面裡執行，回傳目前這個寬度與捲動位置的版面問題。只讀，不改頁面。
// ponytail: 只看目前畫面範圍內的內容；要查其他位置，先捲過去再跑一次。
(() => {
  const vw = document.documentElement.clientWidth, vh = innerHeight;
  const seen = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
  const name = e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '') + ' ' + e.textContent.trim().replace(/\s+/g, ' ').slice(0, 24);
  const all = [...document.querySelectorAll('body *')].filter(seen);

  // 浮動的東西蓋住內容。貼在上緣的窄標題列、面積很小的按鈕、半個畫面以內的滿版下方面板不算，
  // 後者的內容可以往上捲出來看，但頁面底部要留同樣高的空白。
  const floats = all.filter(e => getComputedStyle(e).position === 'fixed').filter(e => {
    const r = e.getBoundingClientRect();
    return r.width * r.height > vw * vh * 0.03 && !(r.top <= 0 && r.height < vh * 0.15) &&
      !(r.width >= vw * 0.95 && r.bottom >= vh - 1 && r.height <= vh * 0.5 + 1);
  });
  const text = all.filter(e => e.matches('p,li,h1,h2,h3,td,pre,summary,button,figure') && !e.querySelector('p,li,pre,button,figure'));
  const covered = floats.map(f => {
    const a = f.getBoundingClientRect();
    const hit = text.filter(t => !f.contains(t) && !t.contains(f)).filter(t => {
      const b = t.getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom, vh) - Math.max(a.top, b.top, 0);
      return w > 8 && h > 8;
    });
    return { by: name(f), count: hit.length, examples: hit.slice(0, 3).map(name) };
  }).filter(x => x.count);

  const overflowX = Math.max(0, document.documentElement.scrollWidth - vw);
  const small = [...new Set(all.filter(e => e.matches('button,select,input,[role=button]') && e.getBoundingClientRect().height < 32).map(name))].slice(0, 8);
  return { ok: !covered.length && !overflowX && !small.length, width: vw, covered, overflowX, small };
})()
