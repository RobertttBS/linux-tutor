// 每堂課的人數和學習排名：畫面。每個 tutor 的這個檔都要逐字相同。
// 暱稱是別人取的，一律用 textContent 放進頁面。伺服器連不上時，整塊都不出現。
import { countText, rankText } from './stats.mjs';

const STAY = 30; // 頁面看得見滿 30 秒才算上過，點錯馬上離開的不算
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const button = (text, f, cls = '') => { const b = el('button', { type: 'button', className: `tq-btn ${cls}`.trim(), textContent: text }); b.addEventListener('click', () => f(b)); return b; };
const link = (text, href, cls = '') => el('a', { href, textContent: text, className: cls });
const TOP = v => el('ol', { className: 'sc-top' }, ...v.top.map(p => el('li', { className: p.me ? 'me' : '' }, el('span', { className: 'n', textContent: `第 ${p.rank} 名` }), el('span', { className: 'who', textContent: p.me ? `${p.nickname}（你）` : p.nickname }), el('span', { textContent: `${p.finished} 堂` }))));

/** 教材頁。done()：這一回上完了沒；onProgress(f)：作答或進度有變時呼叫 f */
export async function lessonPage({ stats, id, done, onProgress, settings, privacy }) {
  const hero = document.querySelector('.hero'), line = el('p', { className: 'sc', hidden: true });
  hero?.append(line);
  const draw = async () => { const all = await stats.counts(), text = all ? countText(all[id]) : ''; line.textContent = text && `這一回：${text}`; line.hidden = !text; };
  /** 還沒答過就問。答了才開始算，兩個選擇一樣明顯 */
  function ask() {
    const box = el('div', { className: 'sc-ask', role: 'group', ariaLabel: '要不要算進人數' }), row = el('div', { className: 'row' }), end = text => { box.replaceChildren(el('p', { className: 'sc', role: 'status', tabIndex: -1, textContent: text })); box.firstChild.focus({ preventScroll: true }); };
    row.append(button('算我一個', async () => { if (!stats.agree()) return end('這個瀏覽器不能存資料，所以沒有算進去。'); end('謝謝，會算進人數。可以隨時在設定取消。'); await check(); }, 'quiet'),
      button('不要', async () => { end('好，不會算進去。'); await stats.refuse(); }, 'quiet'));
    box.append(el('p', {}, '可以把你算進每堂課的人數嗎？同意才會送出：一個隨機編號、哪一回、上過還是上完。', link('隱私說明', privacy)), row);
    hero?.append(box);
  }
  let started = false, told = false, seconds = 0;
  async function check() {
    if (!started) return;
    const end = await done();
    await stats.mark(id, end ? 'f' : 's');
    await draw();
    if (end && !told) { told = true; await tell(); }
  }
  /** 上完之後，在本回小結下面說名次 */
  async function tell() {
    const recap = document.getElementById('recap');
    if (!recap || !await stats.counts()) return;
    const v = await stats.rank().catch(() => null);
    if (v) recap.append(el('p', { className: 'sc-now', role: 'status' }, rankText(v.me)));
    else if (stats.member === 'out') recap.append(el('p', { className: 'sc-now' }, '想知道自己排第幾？', link('加入學習排名', settings)));
  }
  const start = () => { if (!started) { started = true; clearInterval(timer); } check(); };
  const timer = setInterval(() => { if (!document.hidden && ++seconds >= STAY) start(); }, 1000);
  document.addEventListener('click', ev => { if (!started && ev.target.closest?.('.tq-opt, [data-do=start]')) start(); });
  let wait; // 課堂的結果要先寫進瀏覽器，等一下再看
  onProgress(() => { clearTimeout(wait); wait = setTimeout(check, 1500); });
  await draw();
  if (stats.consent === 'ask' && stats.remembers && await stats.counts()) ask(); // 連不上伺服器時不問
  await stats.flush(); // 上次沒送成的
  await draw();
}

/** 有列出每一回的頁面。rows：[[回, 要接在哪個元素後面]]；card：排名卡片接在哪個元素後面，不給就不放 */
export async function listPage({ stats, rows, card, settings }) {
  await stats.catchUp();
  const all = await stats.counts();
  if (!all) return;
  for (const [id, after] of rows) { const text = countText(all[id]); if (text) after.after(el('span', { className: 'sc', textContent: text })); }
  if (!card) return;
  const box = el('section', { className: 'card sc-card' }, el('h2', { textContent: '學習排名' }));
  if (stats.member === 'in') {
    const v = await stats.rank().catch(() => null);
    if (v) { box.append(el('p', { className: 'sc-me', textContent: rankText(v.me) })); if (v.top.length) box.append(el('details', {}, el('summary', { textContent: `看前 ${v.top.length} 名` }), TOP(v))); }
    else if (stats.member === 'in') return; // 連不上就不出現
  }
  if (stats.member !== 'in') box.append(el('p', {}, stats.member === 'expired' ? '排名的登入過期了。' : '想知道自己排第幾？加入後只會顯示你取的暱稱。', link(stats.member === 'expired' ? '重新登入' : '加入學習排名', settings)));
  card.after(box);
}

/** 設定頁。google()：等 Google 的登入程式載入，回傳 google.accounts.id；沒有就是 null */
export async function settingsPage({ stats, box, clientId, google }) {
  const say = (text, bad) => { msg.textContent = text; msg.className = bad ? 'sc-msg err' : 'sc-msg'; };
  const msg = el('p', { className: 'sc-msg', role: 'status' }), body = el('div');
  const count = el('input', { type: 'checkbox', checked: stats.consent === 'yes' });
  count.addEventListener('change', async () => {
    if (count.checked) { count.checked = stats.agree(); return count.checked ? say('之後會把這個瀏覽器算進人數。') : say('這個瀏覽器不能存資料，所以不會算進去。', true); }
    const gone = await stats.refuse();
    say(gone ? '不會再算進去，伺服器上這個編號的紀錄也刪掉了。已經加總的人數不會扣。' : '不會再算進去。伺服器現在連不上，你之後打開網站時會再試，直到這個編號的紀錄刪掉為止。', !gone);
  });
  box.replaceChildren(body, msg, el('label', { className: 'sc-off' }, count, ' 把這個瀏覽器算進每堂課的人數'));
  stats.flush(); // 剛按過「全部清除」的，把伺服器上的紀錄也刪掉
  /** 做到一半不能再按；沒做成就說原因 */
  const run = (b, f) => {
    const before = stats.member; b.disabled = true; say('');
    return f().catch(e => { say(e.message, true); if (stats.member !== before) draw(); }).finally(() => { b.disabled = false; }); // 登入過期才重畫，不然填好的暱稱和剛拿到的登入會不見
  };
  /** 回不來的動作要按第二次 */
  const sure = (text, f) => button(text, b => { if (b.dataset.sure) return run(b, f); b.dataset.sure = '1'; b.textContent = `確定${text}？再按一次`; setTimeout(() => { delete b.dataset.sure; b.textContent = text; }, 5000); }, 'danger quiet');
  const nameField = value => { const input = el('input', { type: 'text', maxLength: 32, autocomplete: 'off', value }); return [el('label', { className: 'sc-name' }, '暱稱（2 到 16 個字，不要用真名）', input), input]; };

  async function draw() {
    if (!await stats.counts()) return body.replaceChildren(el('p', { textContent: '排名暫時連不上。讀教材和作答不受影響，請晚點再來。' }));
    if (stats.member === 'in') {
      let v; try { v = await stats.rank(); } catch (e) { if (stats.member === 'in') return body.replaceChildren(el('p', { textContent: e.message }), el('div', { className: 'row' }, ...(e.code === 'blocked' ? [quit()] : []))); }
      if (v) return drawIn(v);
    }
    await drawOut();
  }
  const quit = () => sure('退出排名', async () => { await stats.leave(); await draw(); say('已經退出，伺服器上的暱稱和紀錄都刪掉了。'); });
  function drawIn(v) {
    const [label, input] = nameField(v.me.nickname), row = el('div', { className: 'row' });
    row.append(button('改暱稱', b => run(b, async () => { drawIn(await stats.rename(input.value)); say('暱稱改好了。'); })),
      button('在這台登出', b => run(b, async () => { await stats.logout(); await draw(); say('這台已經登出，名次會留著。'); }), 'quiet'), quit());
    body.replaceChildren(el('p', { className: 'sc-me', textContent: rankText(v.me) }), ...(v.top.length ? [TOP(v)] : []), label, row);
  }
  async function drawOut() {
    if (stats.member === 'expired') say('排名的登入過期了，請重新登入。');
    const [label, input] = nameField(''), place = el('div', { className: 'sc-g' }, '正在載入 Google 登入…');
    let credential = '';
    const go = () => run(again, async () => { const v = await stats.join(credential, input.value); say('已經加入。'); drawIn(v); });
    const again = button('用這個暱稱加入', go, 'main'); again.hidden = true;
    body.replaceChildren(label, place, again);
    const id = clientId && await google();
    if (!id) { place.textContent = clientId ? '載入不了 Google 登入，可能被瀏覽器或外掛擋住。' : '這個網站還沒開放 Google 登入。'; return; }
    // 暱稱沒過（沒填、重複）時留著憑證，改好按鈕再送一次，不用重新登入
    id.initialize({ client_id: clientId, callback: r => { credential = r.credential; again.hidden = false; go(); } });
    place.textContent = '';
    id.renderButton(place, { theme: 'outline', size: 'large', text: 'continue_with', locale: 'zh_TW' });
  }
  document.addEventListener('tutor:wiped', () => { count.checked = stats.consent === 'yes'; draw(); });
  await draw();
}
