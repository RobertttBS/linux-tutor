// Cloudflare Worker 的入口。只處理 /api/*，其他都是靜態檔案（見 wrangler.jsonc）
import { createApp } from './app.mjs';
import * as site from './site.mjs';

export default createApp(site);
