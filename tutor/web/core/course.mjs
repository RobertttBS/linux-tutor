// 這套教材的名稱與家教設定。換成別的教材時只改這裡
export const COURSE = { name: 'Linux 核心導讀', subject: 'Linux kernel', tag: 'linux' };

/** Gemini 的預設設定，本機版和網站版相同 */
export const GEMINI = {
  model: 'gemini-live-1', lang: 'zh-Hant', voice: '', apiVersion: 'v1beta',
  httpBase: 'https://generativelanguage.googleapis.com', wsBase: 'wss://generativelanguage.googleapis.com',
};
