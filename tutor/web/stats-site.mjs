// 每堂課的人數和學習排名：這個網站各頁怎麼接上去。只有網站版會載入（tools/build-site.js 加的），GitHub Pages 和本機服務沒有。
import { SITE } from './static/site-config.mjs';
import { createStats } from './stats.mjs';
import { cachedFetch } from './stats-cache.mjs';
import { lessonPage, listPage, settingsPage } from './stats-ui.mjs';

const bank = window.TUTOR_BANK, P = window.TutorProgress, SETTINGS = '/settings#rank', $$ = s => [...document.querySelectorAll(s)];
/** 回 → 有幾節。教材頁只有自己這一回 */
const totals = window.TUTOR_LESSONS || (bank ? { [bank.id]: bank.sections.length } : {});
/** 和進度頁的「全部學過」同一個標準，自己標的也算 */
const finished = async () => Object.entries(totals).filter(([id, n]) => P.count(id, n).passed === n).map(([id]) => id);
let ls = null; try { ls = window.localStorage; } catch { /* 不准存：只看得到人數 */ }
const box = document.getElementById('rank-box');
const stats = createStats({ ls, finished, ...(!box && { fetchImpl: cachedFetch({ ls }) }) }); // 設定頁要知道伺服器現在連不連得上，所以不用暫存

if (box) settingsPage({ stats, box, clientId: SITE.googleClientId, google: async () => {
  for (let i = 0; i < 100 && !window.google?.accounts?.id; i++) await new Promise(r => setTimeout(r, 100)); // static/settings.mjs 會載入
  return window.google?.accounts?.id || null;
} });
else if (bank) lessonPage({ stats, id: bank.id, settings: SETTINGS, done: async () => (await finished()).length > 0, onProgress: f => P.onChange(f) });
else {
  const here = Object.keys(totals), dir = location.pathname.match(/\/codestory\/([\w-]+)\//)?.[1]; // 一章的目錄頁
  // 人數接在標題後面，同一行靠右（stats-site.css）。空格換成不斷行的，窄螢幕才不會把「45 人」拆成兩行
  const beside = e => ({ after: s => { s.textContent = s.textContent.replace(/ /g, '\u00a0'); e.after(s); } });
  listPage({ stats, settings: SETTINGS, card: dir ? null : document.querySelector('[data-tp-top]'),
    rows: dir ? $$('.ch').map(e => [here.find(id => `${dir}/${e.querySelector('a.tt')?.getAttribute('href')}`.replace(/\.html$/, '') === id), beside(e.querySelector('a.tt'))]).filter(([id]) => id) : $$('[data-bank], [data-tp-id]').map(e => [e.dataset.bank || e.dataset.tpId, beside(e.dataset.bank ? e.querySelector('a') : e.previousElementSibling)]) }); // 首頁和進度頁
}
