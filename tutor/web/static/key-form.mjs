// 貼上 API key 的表單。家教面板和設定頁共用
import { getKey, setKey, remembered } from './keys.mjs';

/** done：存好之後呼叫；privacy：隱私說明頁的網址 */
export function keyForm({ done, privacy }) {
  const f = document.createElement('form');
  f.className = 'tk';
  f.innerHTML = `<p><b>貼上你自己的 Gemini API key</b></p>
    <p>到 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a> 申請。建議為這個網站另外建一把，不用時就刪掉。</p>
    <label class="tk-f">API key<input type="password" autocomplete="off" spellcheck="false" required></label>
    <p>建議把 key <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener noreferrer">限制為只能用 Gemini API</a>。用付費層時，再設<a href="https://aistudio.google.com/spend" target="_blank" rel="noopener noreferrer">每月用量上限</a>；上限約慢 10 分鐘生效，可能稍微超出。</p>
    <label class="tk-c"><input type="checkbox" data-k="remember"><span>記住在這台裝置。共用的電腦不要勾；不勾的話，關掉分頁就清除。</span></label>
    <label class="tk-c"><input type="checkbox" data-k="agree" required><span>我已滿 18 歲，並了解語音會直接送到 Google，費用算在我的帳號。免費層的內容可能被 Google 用來改進產品，也可能由人工審閱。</span></label>
    <p class="tk-e" role="alert"></p>
    <button class="tq-btn main">儲存</button> <a class="tk-p" target="_blank" rel="noopener">key 會怎麼使用</a>`;
  const [key, remember] = f.querySelectorAll('input');
  f.querySelector('.tk-p').href = privacy;
  remember.checked = remembered();
  f.addEventListener('submit', ev => {
    ev.preventDefault();
    try {
      const kept = setKey(key.value, remember.checked);
      key.value = '';
      done({ kept });
    } catch (e) { f.querySelector('.tk-e').textContent = e.message; key.focus(); }
  });
  return f;
}
export const hasKey = () => !!getKey();
