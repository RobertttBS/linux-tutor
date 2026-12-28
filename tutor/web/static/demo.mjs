// 示範課（?demo）：課堂程式和真的上課一樣，但存檔和進度只放記憶體，不讀也不寫讀者的紀錄
import { createApi } from './api.mjs';
import { load } from './panel.mjs';
import { demoOptions } from '../demo-live.mjs';
import { SCRIPT } from '../demo-script.mjs';

/** 不是示範用的那一回就回傳 null，照平常的頁面開 */
export function open(bank) {
  if (bank !== SCRIPT.bank) return null;
  const db = { get: async () => undefined, put: async () => {}, del: async () => {} }, progress = { status: () => 'open', set() {} };
  const api = createApi({ cfg: {}, load, db, progress, getKey: () => '' });
  return { api, script: SCRIPT, options: more => demoOptions({ api, script: SCRIPT, load, ...more }) };
}
