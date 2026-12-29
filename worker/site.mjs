// 這個網站自己的設定。其他程式和 zephyr-tutor 共用
import { SITE as CONFIG } from '../tutor/web/static/site-config.mjs';

export const SITE = 'linux';
/** Google 登入的憑證只收發給這個 client ID 的 */
export const CLIENT_ID = CONFIG.googleClientId;
export { default as LESSONS } from './lessons.mjs';
