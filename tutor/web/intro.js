// 第一次來的讀者：首頁先看到介紹卡片，教材頁上方有一行「看示範」。用過任何功能，或按過任一顆按鈕，就不再出現。
// 狀態只存在這個瀏覽器，不同步。要在畫面出現之前決定，所以是一般 script，不是 module。
// zephyr-tutor 和 linux-tutor 共用這個檔，兩邊要逐字相同；data-key 是存的名稱，data-demo 是示範課的網址。
(function () {
'use strict';
const { key: KEY, demo } = document.currentScript.dataset, root = document.documentElement;
const USED = /^(tutor|tutor-at):|^zt-/; // 作答、進度、key 和設定，都是這幾種開頭。KEY 也是
let seen = false;
function check() {
  try { for (let i = 0; i < localStorage.length && !seen; i++) seen = USED.test(localStorage.key(i)); } catch (e) { /* 不准存：每次都當成第一次，按鈕照樣能用 */ }
  if (seen) root.dataset.intro = 'seen';
}
function done() {
  seen = true;
  try { localStorage.setItem(KEY, '1'); } catch (e) { /* 這一頁照樣有效 */ }
}
window.TutorIntro = { demo, done, get seen() { return seen; } };
check();
// 離開這一頁或從別頁回來時才換版面，按下去的當下畫面不會跳
for (const t of ['pagehide', 'pageshow']) addEventListener(t, check);
document.addEventListener('visibilitychange', check);
document.addEventListener('click', ev => { if (ev.target.closest && ev.target.closest('[data-intro-done]')) done(); });

if (new URLSearchParams(location.search).has('demo')) done();
const wrap = document.getElementById('wrap'); // 只有教材頁有
if (!wrap || seen) return;
wrap.insertAdjacentHTML('beforebegin', '<p class="tq-hint"><a data-intro-done>第一次來？看示範</a><button type="button" data-intro-done aria-label="關閉這一行">×</button></p>');
const hint = wrap.previousElementSibling;
hint.querySelector('a').href = demo;
hint.querySelector('button').addEventListener('click', () => hint.remove());
})();
