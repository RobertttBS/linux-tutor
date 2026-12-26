// 深淺色：和教材頁用同一個設定。放在 <head>，開頁才不會閃
(function () {
  const root = document.documentElement;
  try { const t = localStorage.getItem('cs-theme'); if (t) root.dataset.theme = t; } catch (e) { /* 存不了就跟著系統 */ }
  addEventListener('DOMContentLoaded', () => {
    document.getElementById('theme').addEventListener('click', () => {
      const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
      root.dataset.theme = dark ? 'light' : 'dark';
      try { localStorage.setItem('cs-theme', root.dataset.theme); } catch (e) { /* 只影響這一頁 */ }
    });
  });
})();
