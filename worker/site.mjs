// 這個網站自己的設定。其他程式和 zephyr-tutor 共用
import { SITE as CONFIG } from '../tutor/web/static/site-config.mjs';

export const SITE = 'linux';
/** 同一個 Cloudflare 帳號有幾個網站用這個功能（zephyr、linux、algorithm）。免費的寫入額度合起來算，多一個網站時，每個 repo 都要改 */
export const SITES = 3;
/** Google 登入的憑證只收發給這個 client ID 的 */
export const CLIENT_ID = CONFIG.googleClientId;
export { default as LESSONS } from './lessons.mjs';
