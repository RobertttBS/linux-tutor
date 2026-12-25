// 讀 tutor/.env。系統環境變數優先。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const q = m[2].match(/^(['"])(.*)\1$/);
    out[m[1]] = q ? q[2] : m[2].replace(/\s+#.*$/, '');
  }
  return out;
}

function loadConfig({ file = path.join(__dirname, '..', '.env'), env = process.env } = {}) {
  let f = {};
  try { f = parseEnv(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const get = (k, d = '') => env[k] || f[k] || d;
  const notes = get('NOTES_DIR', path.join(__dirname, '..', 'notes')).replace(/^~(?=\/|$)/, os.homedir());
  return {
    key: get('GEMINI_API_KEY'),
    model: get('TUTOR_MODEL', 'gemini-live-1'),
    lang: get('TUTOR_LANG', 'zh-Hant'),
    voice: get('TUTOR_VOICE'),
    port: Number(get('TUTOR_PORT', '4174')),
    notesDir: path.resolve(notes),
    apiVersion: 'v1beta',
    httpBase: 'https://generativelanguage.googleapis.com',
    wsBase: 'wss://generativelanguage.googleapis.com',
  };
}

/** 這套教材的名稱。換成別的教材時只改這裡 */
const COURSE = { name: 'Linux 核心導讀', subject: 'Linux kernel', tag: 'linux' };

module.exports = { parseEnv, loadConfig, COURSE };
