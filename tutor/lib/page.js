// 讀教材頁的檔案。文字處理和圖的轉換在 web/core/page.mjs，和瀏覽器版共用
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../web/core/page.mjs');

const REPO = path.resolve(__dirname, '..', '..');
const loadPage = (rel, repo = REPO) => core.extractData(fs.readFileSync(path.join(repo, rel), 'utf8'));

module.exports = { ...core, REPO, loadPage };
