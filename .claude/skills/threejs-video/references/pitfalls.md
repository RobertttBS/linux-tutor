# 踩坑清單

開工先讀。踩到新坑就補一條：症狀 → 原因 → 修法。

- **第一格文字是豆腐或字體不對** → 字體還沒載入就渲染。修法：`document.fonts.ready` 之後才設 `window.ready = true`，渲染腳本等 ready 才開始。
- **輸出顏色偏灰、跟瀏覽器看的不一樣** → 顏色空間沒設。修法：`renderer.outputColorSpace = THREE.SRGBColorSpace`；CanvasTexture 設 `texture.colorSpace = THREE.SRGBColorSpace`。
- **動畫每次渲染結果不同** → 用了即時計時或未種子化隨機。修法：所有動畫由 `renderFrame(t)` 的 t 驅動；隨機用 mulberry32 固定種子。
- **截圖是空白或上一格殘影** → 截圖時機早於 GPU 完成。修法：renderFrame 內同步 `renderer.render()` 後才回傳；Puppeteer 截圖前 `await page.evaluate(() => new Promise(r => requestAnimationFrame(r)))`。
- **中文標題被截斷** → CanvasTexture 寬度估算用英文寬度。修法：用 `ctx.measureText` 實測，留 10% 邊距；長標題自動縮字級。
- **渲染很慢（一格數秒）** → 陰影貼圖太大或粒子過多。修法：陰影 1024 足夠；粒子用 Points 不要用個別 Mesh；關閉 antialias 改用 FXAA 或直接接受（1080 寬下鋸齒不明顯）。
- **MP4 在手機上播不了** → 編碼不是 yuv420p。修法：ffmpeg 加 `-pix_fmt yuv420p -profile:v high`。
- **直式影片上下黑邊** → 場景 aspect 跟輸出解析度不一致。修法：camera.aspect = CONFIG.width / CONFIG.height，renderer.setSize 用 CONFIG 值，不要用 window.innerWidth。
- **3D 卡片或膠囊被背景漸層蓋住** → 背景 `ShaderMaterial` 關了 `depthTest`/`depthWrite` 時，若 `renderOrder` 大於卡片就會蓋過去。修法：背景固定放 `renderOrder = -10`；疊在轉場藍底（`renderOrder = 50`）上的透明卡片設 `renderOrder = 69`，其上文字設 `71`。
- **3D 卡片翻面時背面文字破碎** → 翻面（`rotation.y = Math.PI`）後，背面文字和卡片背面或倒角貼太近產生 Z-fighting。修法：正面文字放 `z = +0.02`，背面文字群組往卡片厚度後方再偏移（例如厚度 `d/100` 加兩倍倒角再多 `0.04`；`d = 40` 時放 `z = -0.5`）。
- **圓角卡片倒角出現缺口** → `THREE.Shape` 用 `lineTo` 接 `absarc` 時，切點會產生重複頂點，導致 `ExtrudeGeometry` 倒角破洞。修法：先用 `s.getPoints(20).filter((p, i, A) => p.distanceTo(A[(i + A.length - 1) % A.length]) > 1e-4)` 濾掉重複頂點，再重建 `new THREE.Shape(pts)`。
